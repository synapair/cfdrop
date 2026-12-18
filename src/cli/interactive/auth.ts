/**
 * Interactive Cloudflare OAuth 2.0 login flow (Browser PKCE + Device Code + Account Discovery).
 */

import {
  CloudflareClient,
  getGlobalConfigPath,
  loginWithBrowserPkce,
  loginWithDeviceFlow,
  saveConfigFile,
  saveOAuthTokens,
} from "../../core/index.ts";
import type { OAuthTokenSet, ResolvedConfig } from "../../core/index.ts";
import { openInBrowser } from "../browser.ts";
import { copyToClipboard } from "../clipboard.ts";
import { createTranslator } from "../i18n/index.ts";
import { Spinner, renderBox, selectPrompt, style, textPrompt } from "../ui.ts";
import { print, toConfigFilePayload } from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";

// ---------------------------------------------------------------------------
// Cloudflare OAuth 2.0 Login Flow (Browser PKCE + Device Code + Account Discovery)
// ---------------------------------------------------------------------------

export interface RunOAuthLoginOptions {
  /** Force flow type ("browser" or "device"). Prompts interactively if omitted. */
  flow?: "browser" | "device";
  /** Explicit OAuth clientId override. */
  clientId?: string;
  /** Skip auto-opening system browser in PKCE flow. */
  noBrowser?: boolean;
  /** Persist discovered accountId & clientId to global config automatically (used by `cfdrop login`). */
  autoSaveConfig?: boolean;
}

export async function runOAuthLoginFlow(
  initialConfig: ResolvedConfig,
  ctx: InteractiveContext,
  options: RunOAuthLoginOptions = {},
): Promise<ResolvedConfig> {
  const config: ResolvedConfig = {
    ...initialConfig,
    oauth: { ...initialConfig.oauth },
  };
  const t = createTranslator(config.language);

  const flow: "browser" | "device" =
    options.flow ??
    (await selectPrompt<"browser" | "device">({
      message: t("oauth.methodPrompt"),
      hint: t("common.navHint"),
      options: [
        {
          value: "browser",
          label: t("oauth.methodBrowser"),
          hint: t("oauth.methodBrowserHint"),
        },
        {
          value: "device",
          label: t("oauth.methodDevice"),
          hint: t("oauth.methodDeviceHint"),
        },
      ],
    }));

  let clientId = options.clientId?.trim() || config.oauth.clientId?.trim() || "";
  if (!clientId) {
    print("");
    print(
      renderBox(
        t("oauth.guideTitle"),
        [
          t("oauth.guideBody1"),
          t("oauth.guideBody2"),
          ...(flow === "browser"
            ? ["", style.cyan(t("oauth.guideRedirect", { uri: config.oauth.redirectUri }))]
            : []),
        ],
        { accent: "cyan" },
      ),
    );
    print("");

    clientId = await textPrompt({
      message: t("oauth.clientIdPrompt"),
      placeholder: t("oauth.clientIdPlaceholder"),
      emptyLabel: t("common.empty"),
      validate: (v) => (v.trim() ? undefined : t("oauth.clientIdRequired")),
      transform: (v) => v.trim(),
    });
  }
  config.oauth.clientId = clientId;

  let tokens: OAuthTokenSet;
  if (flow === "browser") {
    const spinner = new Spinner(t("oauth.waitingCallback"));
    try {
      tokens = await loginWithBrowserPkce({
        clientId,
        clientSecret: config.oauth.clientSecret,
        redirectUri: config.oauth.redirectUri,
        scopes: config.oauth.scopes,
        issuerUrl: config.oauth.issuerUrl,
        onAuthUrl: async ({ authorizeUrl }) => {
          const opened = options.noBrowser ? false : await openInBrowser(authorizeUrl);
          if (opened) {
            print(`  ${style.cyan("↗")} ${t("oauth.openingBrowser")}`);
          } else {
            print(`  ${style.yellow("!")} ${t("oauth.openUrlManually")}`);
          }
          print(`  ${style.underline(style.cyan(authorizeUrl))}\n`);
          spinner.start();
        },
      });
      spinner.succeed(t("oauth.loginSuccess"));
    } catch (err) {
      spinner.fail(t("oauth.loginFailed"));
      throw err;
    }
  } else {
    const spinner = new Spinner(t("oauth.deviceWaiting"));
    try {
      tokens = await loginWithDeviceFlow({
        clientId,
        clientSecret: config.oauth.clientSecret,
        scopes: config.oauth.scopes,
        issuerUrl: config.oauth.issuerUrl,
        onDeviceCode: async (info) => {
          const clipboardFn = ctx.copyClipboard ?? copyToClipboard;
          const copied = await clipboardFn(info.userCode);
          const openUrl = info.verificationUriComplete ?? info.verificationUri;
          if (!options.noBrowser) {
            await openInBrowser(openUrl);
          }
          print("");
          print(
            renderBox(
              t("oauth.deviceBoxTitle"),
              [
                t("oauth.deviceStep1"),
                `  ${style.bold(style.cyan(info.verificationUri))}`,
                "",
                t("oauth.deviceStep2"),
                `  ${style.badgeBrand(info.userCode)}${
                  copied ? `  ${style.green(t("oauth.deviceCodeCopied"))}` : ""
                }`,
              ],
              { accent: "brand" },
            ),
          );
          print("");
          spinner.start();
        },
      });
      spinner.succeed(t("oauth.loginSuccess"));
    } catch (err) {
      spinner.fail(t("oauth.loginFailed"));
      throw err;
    }
  }

  // Persist OAuth token set securely (`chmod 0600`)
  await saveOAuthTokens(config.oauthTokenPath, tokens);
  config.oauthTokens = tokens;
  config.authMode = "oauth";
  config.apiToken = tokens.accessToken;

  // Auto-discover Cloudflare Account ID via `/accounts`
  const accSpinner = new Spinner(t("oauth.fetchingAccounts")).start();
  try {
    const accounts = await CloudflareClient.listAccountsWithToken(tokens.accessToken);
    accSpinner.stop();
    if (accounts.length === 1) {
      config.accountId = accounts[0]!.id;
      print(
        `  ${style.green("✔")} ${t("oauth.accountAutoSelected", {
          name: accounts[0]!.name,
          id: accounts[0]!.id,
        })}`,
      );
    } else if (accounts.length > 1) {
      config.accountId = await selectPrompt<string>({
        message: t("oauth.selectAccount"),
        hint: t("common.navHint"),
        options: accounts.map((acc) => ({
          value: acc.id,
          label: acc.name,
          hint: acc.id,
        })),
      });
    } else {
      print(`  ${style.yellow("!")} ${t("oauth.noAccountsFound")}`);
    }
  } catch {
    accSpinner.stop();
    print(`  ${style.yellow("!")} ${t("oauth.noAccountsFound")}`);
  }

  if (options.autoSaveConfig) {
    const targetPath = ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env);
    await saveConfigFile(targetPath, toConfigFilePayload(config));
    config.loadedSources = Array.from(new Set([...config.loadedSources, targetPath]));
    print(
      `  ${style.green("✔")} ${t("setup.saved", { path: style.cyan(targetPath) })} ${style.gray(
        "(mode 0600)",
      )}`,
    );
  }

  return config;
}
