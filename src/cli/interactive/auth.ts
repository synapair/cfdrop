/**
 * Interactive Cloudflare OAuth 2.0 login flow (browser, or a pasted code) and account discovery.
 */

import {
  CloudflareClient,
  getGlobalConfigPath,
  loginWithBrowserPkce,
  loginWithPastedCode,
  saveConfigFile,
  saveOAuthTokens,
} from "../../core/index.ts";
import type { OAuthTokenSet, ResolvedConfig } from "../../core/index.ts";
import { openInBrowser } from "../browser.ts";
import { createTranslator } from "../i18n/index.ts";
import { Spinner, passwordPrompt, renderBox, selectPrompt, style, textPrompt } from "../ui.ts";
import { print, toConfigFilePayload } from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";

// ---------------------------------------------------------------------------
// Cloudflare OAuth 2.0 login (browser, or a pasted code) and account discovery
// ---------------------------------------------------------------------------

export interface RunOAuthLoginOptions {
  /** "remote": approve on any device and paste the code. Prompts interactively if omitted. */
  flow?: "browser" | "remote";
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

  const flow: "browser" | "remote" =
    options.flow ??
    (await selectPrompt<"browser" | "remote">({
      message: t("oauth.methodPrompt"),
      hint: t("common.navHint"),
      options: [
        {
          value: "browser",
          label: t("oauth.methodBrowser"),
          hint: t("oauth.methodBrowserHint"),
        },
        {
          value: "remote",
          label: t("oauth.methodRemote"),
          hint: t("oauth.methodRemoteHint"),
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
          if (!opened) print(`  ${style.gray(t("oauth.remoteHint"))}\n`);
          spinner.start();
        },
      });
      spinner.succeed(t("oauth.loginSuccess"));
    } catch (err) {
      spinner.fail(t("oauth.loginFailed"));
      throw err;
    }
  } else {
    tokens = await loginWithPastedCode({
      clientId,
      clientSecret: config.oauth.clientSecret,
      redirectUri: config.oauth.redirectUri,
      scopes: config.oauth.scopes,
      issuerUrl: config.oauth.issuerUrl,
      readCode: async ({ authorizeUrl, showsCode, isValid }) => {
        print("");
        print(`  ${style.bold(t("oauth.remoteStep1"))}`);
        // On a line of its own, so that it can be selected and copied.
        print(`\n${style.underline(style.cyan(authorizeUrl))}\n`);
        print(`  ${style.bold(t(showsCode ? "oauth.remoteStep2" : "oauth.remoteStep2Address"))}\n`);
        return passwordPrompt({
          message: t("oauth.remotePrompt"),
          requiredMessage: t("oauth.remoteInvalid"),
          validate: (value) => (isValid(value) ? undefined : t("oauth.remoteInvalid")),
        });
      },
    });
    print(`  ${style.green("\u2714")} ${t("oauth.loginSuccess")}`);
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
