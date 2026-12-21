import React from "react";
import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../../../shared/index.ts";
import type { CfDropAdapter } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";

/**
 * Small credit line under every page: the version, the author, and the source code.
 * Links open through the adapter so the desktop app sends them to the default browser.
 */
export function AppFooter({ adapter, version }: { adapter: CfDropAdapter; version?: string }) {
  const { t } = useI18n();

  const link = (href: string, label: React.ReactNode) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(ev) => {
        ev.preventDefault();
        void adapter.openExternalUrl(href);
      }}
      className="rounded font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {label}
    </a>
  );

  return (
    <footer className="mt-12 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-border pt-6 text-xs text-faint-foreground">
      <span>CF Drop{version ? ` v${version}` : ""}</span>
      <span aria-hidden="true">·</span>
      <span>
        {t("footer.madeBy")} {link(AUTHOR_URL, AUTHOR_NAME)}
      </span>
      <span aria-hidden="true">·</span>
      {link(REPOSITORY_URL, t("footer.sourceCode"))}
    </footer>
  );
}
