import { useCallback, useEffect, useState } from "react";
import type { ActiveTab } from "./useWindowFileHandlers.ts";

const TABS: readonly ActiveTab[] = ["upload", "history", "settings"];

/**
 * Reads the tab from the URL hash (`#/history`, `#/settings`; no hash is Upload). A hash is
 * used rather than a path so it works the same on the local server, the hosted Worker, and the
 * desktop app's `file://` pages, and needs no server routes.
 */
function tabFromLocation(): ActiveTab {
  const name = window.location.hash.replace(/^#\/?/, "");
  return (TABS as readonly string[]).includes(name) ? (name as ActiveTab) : "upload";
}

/**
 * The active tab, kept in sync with the URL: switching tabs adds a history entry, so
 * Back/Forward move between tabs, and a reload or shared link opens the same tab.
 */
export function useTabRoute(): [ActiveTab, (tab: ActiveTab) => void] {
  const [tab, setTabState] = useState<ActiveTab>(tabFromLocation);

  useEffect(() => {
    const sync = () => setTabState(tabFromLocation());
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  const setTab = useCallback((next: ActiveTab) => {
    setTabState(next);
    if (tabFromLocation() === next) return;
    const { pathname, search } = window.location;
    const url = next === "upload" ? `${pathname}${search}` : `${pathname}${search}#/${next}`;
    window.history.pushState(null, "", url);
  }, []);

  return [tab, setTab];
}
