import { logoutOAuth } from "../../core/index.ts";
import { runOAuthLoginFlow } from "../interactive/index.ts";
import { PromptCancelledError, renderBox, renderKeyValue, style } from "../ui.ts";
import type { CliCommandContext } from "./context.ts";

export async function handleLogin(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, interactive, interactiveCtx, out } = ctx;
  try {
    const updated = await runOAuthLoginFlow(config, interactiveCtx, {
      flow: values.remote || values.device ? "remote" : interactive ? undefined : "browser",
      clientId: values["client-id"],
      noBrowser: values["no-browser"],
      autoSaveConfig: true,
    });
    if (values.json) {
      out(
        JSON.stringify(
          {
            ok: true,
            authMode: updated.authMode,
            accountId: updated.accountId,
            userEmail: updated.oauthTokens?.userEmail,
            expiresAt: updated.oauthTokens?.expiresAt,
          },
          null,
          2,
        ),
      );
    }
    return 0;
  } catch (err) {
    if (err instanceof PromptCancelledError) {
      out(style.gray(t("common.cancelled")));
      return 0;
    }
    throw err;
  }
}

export async function handleLogout(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, out } = ctx;
  const res = await logoutOAuth({
    tokenPath: config.oauthTokenPath,
    clientSecret: config.oauth.clientSecret,
  });
  if (values.json) {
    out(JSON.stringify(res, null, 2));
  } else if (res.removedLocalFile) {
    out(`  ${style.green("✔")} ${t("oauth.loggedOut")}`);
  } else {
    out(`  ${style.gray(t("oauth.notLoggedIn"))}`);
  }
  return 0;
}

export function handleWhoami(ctx: CliCommandContext): number {
  const { config, t, values, out } = ctx;
  const summary = {
    authMode: config.authMode,
    accountId: config.accountId || null,
    userEmail: config.oauthTokens?.userEmail ?? null,
    expiresAt: config.oauthTokens?.expiresAt ?? null,
    hasRefreshToken: Boolean(config.oauthTokens?.refreshToken),
    workerName: config.workerName,
  };
  if (values.json) {
    out(JSON.stringify(summary, null, 2));
    return 0;
  }

  const modeText =
    config.authMode === "oauth"
      ? style.green(t("oauth.modeOAuth"))
      : config.authMode === "api-token"
        ? style.cyan(t("oauth.modeApiToken"))
        : style.yellow(t("oauth.modeNone"));
  const rows: Array<[string, string]> = [
    [t("oauth.labelAuthMode"), modeText],
    [t("settings.labelAccount"), config.accountId || style.yellow(t("common.notSet"))],
  ];
  if (config.oauthTokens?.userEmail) {
    rows.push([t("oauth.labelUser"), config.oauthTokens.userEmail]);
  }
  if (config.authMode === "oauth") {
    rows.push([
      t("oauth.labelExpires"),
      config.oauthTokens?.expiresAt ?? style.gray(t("upload.expiresNever")),
    ]);
    rows.push([
      t("oauth.labelRefresh"),
      config.oauthTokens?.refreshToken
        ? style.green(t("common.on"))
        : style.gray(t("common.off")),
    ]);
  }
  rows.push([t("settings.labelWorker"), config.workerName]);
  out(renderBox(t("oauth.whoamiTitle"), renderKeyValue(rows), { accent: "brand" }));
  return 0;
}
