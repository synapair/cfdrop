/**
 * Returns true when the UI runs on macOS (or iOS/iPadOS), where shortcuts use the
 * Command key. Every other platform uses Ctrl.
 */
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const COMMAND_SYMBOL = "\u2318";

/**
 * Formats a keyboard shortcut for the current platform.
 *
 * @param key Key shown after the modifier: `shortcutLabel("O")` gives "Cmd-symbol + O"
 *   on Apple platforms and "Ctrl+O" elsewhere.
 * @param otherPlatformsKey Optional key name for non-Apple platforms, e.g. the return
 *   symbol on macOS but "Enter" elsewhere.
 */
export function shortcutLabel(key: string, otherPlatformsKey: string = key): string {
  return isApplePlatform() ? `${COMMAND_SYMBOL}${key}` : `Ctrl+${otherPlatformsKey}`;
}
