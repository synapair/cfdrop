import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

/**
 * Content Security Policy for the packaged app. Added only to production builds, because the
 * Vite dev server injects inline scripts for hot reload. All Cloudflare traffic goes through
 * the main process, so the renderer needs no network access at all.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "cfdrop-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig({
  // Relative asset URLs, because the packaged app loads index.html from disk (file://).
  base: "./",
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  server: {
    port: 5174,
    strictPort: true,
  },
  build: {
    outDir: "out/renderer",
    emptyOutDir: true,
    rollupOptions: {
      // index.html: main window. share.html: the "Share with CF Drop" window.
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        share: resolve(import.meta.dirname, "share.html"),
      },
    },
  },
});
