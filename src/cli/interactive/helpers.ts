/**
 * Shared helpers for the interactive CLI flows (status line, diagnostics, error box, language picker).
 */

import { basename } from "node:path";
import {
  CloudflareApiError,
  CloudflareClient,
  LOCALE_INFO,
  SUPPORTED_LOCALES,
  getR2DashboardUrl,
  isR2NotEnabledError,
  resolveValidAuthConfig,
} from "../../core/index.ts";
import type { CfDropConfigFile, Locale, ResolvedConfig } from "../../core/index.ts";
import type { Translator } from "../i18n/index.ts";
import { Spinner, renderBox, selectPrompt, style } from "../ui.ts";

export interface InteractiveContext {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  globalConfigPath?: string;
  client?: CloudflareClient;
  copyClipboard?: (text: string) => Promise<boolean>;
  initialLanguage?: Locale;
}

export function print(text: string = ""): void {
  process.stdout.write(`${text}\n`);
}

export function hasCredentials(config: ResolvedConfig): boolean {
  return Boolean(config.accountId && config.apiToken);
}

export function localeDisplayName(locale: Locale): string {
  const info = LOCALE_INFO[locale];
  return info.nativeName === info.englishName
    ? `${info.nativeName} (${info.code})`
    : `${info.nativeName} / ${info.englishName} (${info.code})`;
}

export function buildStatusLine(config: ResolvedConfig, t: Translator): string {
  if (!hasCredentials(config)) {
    return `${style.badgeYellow(t("status.unconfiguredBadge"))}  ${style.gray(
      t("status.unconfiguredDesc"),
    )}`;
  }
  const sourceLabel =
    config.authMode === "oauth"
      ? config.oauthTokens?.userEmail
        ? `OAuth (${config.oauthTokens.userEmail})`
        : "OAuth"
      : config.loadedSources.length > 0
        ? basename(config.loadedSources[config.loadedSources.length - 1]!)
        : "env";
  return `${style.badgeGreen(t("status.readyBadge"))}  ${style.gray(
    t("status.readyDesc", {
      worker: config.workerName,
      bucket: config.r2BucketName,
      source: sourceLabel,
    }),
  )}`;
}

export function formatErrorBox(error: unknown, t: Translator, accountId?: string): string {
  const lines: string[] = [];
  if (error instanceof CloudflareApiError) {
    lines.push(`${style.red(t("common.cfApiError"))} (HTTP ${error.status})`);
    lines.push(error.message);
    if (isR2NotEnabledError(error)) {
      const url = accountId
        ? getR2DashboardUrl(accountId)
        : "https://dash.cloudflare.com/";
      lines.push("");
      lines.push(style.yellow(t("common.r2NotEnabledHint", { url })));
    } else if (error.status === 401 || error.status === 403) {
      lines.push("");
      lines.push(style.yellow(t("common.permissionHint")));
    }
  } else {
    lines.push(error instanceof Error ? error.message : String(error));
  }
  return renderBox(t("common.errorTitle"), lines, { accent: "red" });
}

export function toConfigFilePayload(config: ResolvedConfig): CfDropConfigFile {
  return {
    accountId: config.accountId || undefined,
    // Only persist static API token; OAuth access/refresh tokens live in `~/.config/cfdrop/oauth-tokens.json`.
    ...(config.authMode === "api-token" && config.apiToken ? { apiToken: config.apiToken } : {}),
    ...(config.oauth.clientId
      ? {
          oauth: {
            clientId: config.oauth.clientId,
            ...(config.oauth.clientSecret ? { clientSecret: config.oauth.clientSecret } : {}),
            redirectUri: config.oauth.redirectUri,
            issuerUrl: config.oauth.issuerUrl,
          },
        }
      : {}),
    workerName: config.workerName,
    r2BucketName: config.r2BucketName,
    storageMode: config.storageMode,
    ...(config.kvNamespaceId ? { kvNamespaceId: config.kvNamespaceId } : {}),
    kvNamespaceTitle: config.kvNamespaceTitle,
    defaultCache: config.defaultCache,
    defaultTrack: config.defaultTrack,
    ...(config.customDomain ? { customDomain: config.customDomain } : {}),
    siteTitle: config.siteTitle,
    language: config.language,
  };
}

// ---------------------------------------------------------------------------
// Live Language Picker
// ---------------------------------------------------------------------------

export async function promptLanguagePicker(
  currentLocale: Locale,
  t: Translator,
): Promise<Locale> {
  const initialIndex = Math.max(0, SUPPORTED_LOCALES.indexOf(currentLocale));
  return selectPrompt<Locale>({
    message: t("settings.langPrompt"),
    hint: t("common.navHint"),
    initialIndex,
    options: SUPPORTED_LOCALES.map((code) => {
      const info = LOCALE_INFO[code];
      return {
        value: code,
        label: info.nativeName,
        hint: info.englishName === info.nativeName ? code : `${info.englishName} (${code})`,
      };
    }),
  });
}

// ---------------------------------------------------------------------------
// Connection Verification Helper
// ---------------------------------------------------------------------------

export async function runConnectionDiagnostics(
  config: ResolvedConfig,
  t: Translator,
  clientOverride?: CloudflareClient,
): Promise<boolean> {
  if (!hasCredentials(config)) {
    print(renderBox(t("conn.title"), [style.yellow(t("conn.needCreds"))], { accent: "red" }));
    return false;
  }

  const spinner = new Spinner(t("conn.checking")).start();
  try {
    const active = clientOverride ? config : await resolveValidAuthConfig(config);
    const client =
      clientOverride ??
      new CloudflareClient({
        accountId: active.accountId,
        apiToken: active.apiToken,
      });
    const check = await client.verifyConnection();
    if (check.ok) {
      spinner.succeed(t("conn.success"));
    } else {
      spinner.fail(t("conn.partialFail"));
    }

    const lines = [
      check.workers.ok
        ? `${style.green("✔")} Workers Scripts    ${style.gray(
            t("conn.workersSubdomain", { subdomain: check.workers.subdomain ?? "" }),
          )}`
        : `${style.red("✖")} Workers Scripts    ${style.red(
            check.workers.error ?? t("conn.missingPerm"),
          )}`,
      check.kv.ok
        ? `${style.green("✔")} Workers KV         ${style.gray(
            t("conn.kvCount", { count: check.kv.count ?? 0 }),
          )}`
        : `${style.red("✖")} Workers KV         ${style.red(
            check.kv.error ?? t("conn.missingPerm"),
          )}`,
      check.r2.ok
        ? `${style.green("✔")} Cloudflare R2      ${style.gray(
            t("conn.r2Count", { count: check.r2.count ?? 0 }),
          )}`
        : check.r2.notEnabled
          ? `${style.yellow("⚠")} Cloudflare R2      ${style.yellow(
              t("conn.r2NotEnabledFallback", {
                url: check.r2.dashboardUrl ?? getR2DashboardUrl(config.accountId),
              }),
            )}`
          : `${style.red("✖")} Cloudflare R2      ${style.red(
              check.r2.error ?? t("conn.missingPerm"),
            )}`,
    ];
    print("");
    print(renderBox(t("conn.title"), lines, { accent: check.ok ? "green" : "red" }));
    return check.ok;
  } catch (err: unknown) {
    spinner.fail(t("conn.failed"));
    print(formatErrorBox(err, t, config.accountId));
    return false;
  }
}
