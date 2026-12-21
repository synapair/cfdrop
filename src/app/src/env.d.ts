import type { DesktopBridge } from "../electron/ipc-contract.ts";

declare global {
  interface Window {
    /** Exposed by `electron/preload.ts`. */
    cfdrop: DesktopBridge;
  }
}

export {};
