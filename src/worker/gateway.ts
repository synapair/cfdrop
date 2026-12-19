/**
 * Compatibility entrypoint re-exporting the modular CF Drop Worker (`src/worker/index.ts`).
 */

export { default } from "./index.ts";
export type { GatewayEnv, WorkerEnv } from "./types.ts";
