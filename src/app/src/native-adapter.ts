import { createHttpAdapter } from "../../shared/index.ts";
import type { CfDropAdapter, OAuthLoginResult, StagedUploadFile } from "../../shared/index.ts";

function getBridgeToken(): string {
  const meta = document.querySelector('meta[name="cfdrop-token"]');
  const fromMeta = meta?.getAttribute("content")?.trim();
  if (fromMeta) return fromMeta;
  return new URLSearchParams(window.location.search).get("token")?.trim() ?? "";
}

export function createNativeAdapter(apiBase: string = "/api"): CfDropAdapter {
  return createHttpAdapter({
    apiBase,
    allowLocalPathUpload: true,

    getHeaders(): Record<string, string> {
      const token = getBridgeToken();
      return token ? { "X-cfdrop-Token": token } : {};
    },

    loginWithBrowserPkce: (client, options) =>
      client.apiJson<OAuthLoginResult>("/auth/oauth/pkce", {
        method: "POST",
        body: JSON.stringify(options ?? {}),
      }),

    async copyText(client, text) {
      try {
        await client.apiJson<{ ok: boolean }>("/native/copy", {
          method: "POST",
          body: JSON.stringify({ text }),
        });
      } catch {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
      }
    },

    async openExternalUrl(client, url) {
      await client.apiJson<{ ok: boolean }>("/native/open-external", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
    },

    extras: (client) => ({
      pickLocalFiles: () =>
        client.apiJson<StagedUploadFile[]>("/native/pick-files", { method: "POST" }),

      consumePendingOpenedFiles: () =>
        client.apiJson<StagedUploadFile[]>("/native/open-with/consume"),

      onExternalFilesOpened(handler: (files: StagedUploadFile[]) => void): () => void {
        const token = getBridgeToken();
        const source = new EventSource(
          `${client.base}/native/events?token=${encodeURIComponent(token)}`,
        );
        const onFiles = (ev: MessageEvent) => {
          try {
            const files = JSON.parse(String(ev.data)) as StagedUploadFile[];
            if (Array.isArray(files) && files.length > 0) {
              handler(files);
            }
          } catch {
            // Ignore malformed event payloads
          }
        };
        source.addEventListener("external-files", onFiles);
        return () => {
          source.removeEventListener("external-files", onFiles);
          source.close();
        };
      },
    }),
  });
}
