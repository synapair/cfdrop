import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "../shared/i18n.ts";
import { pathForLocale, renderPage } from "./seo.ts";

/** Builds one page per language: `index.html` (English), `ja/index.html`, and so on. */
function localizedPages(): Plugin {
  let template = "";
  return {
    name: "cfdrop-localized-pages",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        template = html;
        return renderPage(html, DEFAULT_LOCALE);
      },
    },
    async writeBundle({ dir }) {
      for (const locale of SUPPORTED_LOCALES) {
        if (locale === DEFAULT_LOCALE) continue;
        const folder = join(dir!, pathForLocale(locale));
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, "index.html"), renderPage(template, locale));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localizedPages()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4173",
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
