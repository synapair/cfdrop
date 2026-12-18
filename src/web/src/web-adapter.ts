import { createHttpAdapter } from "../../shared/index.ts";
import type { CfDropAdapter, OAuthLoginResult } from "../../shared/index.ts";

export function createWebAdapter(apiBase: string = "/api"): CfDropAdapter {
  return createHttpAdapter({
    apiBase,

    async loginWithBrowserPkce(client, options) {
      const started = await client.apiJson<{ sessionId: string; authorizeUrl: string }>(
        "/auth/oauth/pkce/start",
        {
          method: "POST",
          body: JSON.stringify(options ?? {}),
        },
      );
      window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");
      return client.apiJson<OAuthLoginResult>(
        `/auth/oauth/pkce/wait/${encodeURIComponent(started.sessionId)}`,
        { method: "GET" },
      );
    },

    async copyText(_client, text) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    },

    async openExternalUrl(_client, url) {
      window.open(url, "_blank", "noopener,noreferrer");
    },
  });
}
