import type {
  CloudflareClient,
  ProgressEvent,
  ResolvedConfig,
  StorageBackend,
} from "../../core/index.ts";
import type { Translator } from "../i18n/index.ts";
import type { InteractiveContext } from "../interactive/index.ts";
import { Spinner, style } from "../ui.ts";

export interface CliFlags {
  worker?: string;
  slug?: string;
  cache?: string;
  expires?: string;
  password?: string;
  "content-type"?: string;
  storage?: string;
  "emit-worker"?: string;
  "client-id"?: string;
  lang?: string;
  remote: boolean;
  device: boolean;
  "no-browser": boolean;
  track: boolean;
  deploy: boolean;
  "rotate-secret": boolean;
  "no-copy": boolean;
  json: boolean;
  global: boolean;
  help: boolean;
  version: boolean;
}

export interface CliCommandContext {
  config: ResolvedConfig;
  t: Translator;
  values: CliFlags;
  args: string[];
  interactive: boolean;
  interactiveCtx: InteractiveContext;
  out: (msg: string) => void;
  errOut: (msg: string) => void;
  clipboardFn: (text: string) => Promise<boolean>;
  client?: CloudflareClient;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  globalConfigPath?: string;
}

export function createProgressReporter(
  ctx: CliCommandContext,
  initialLabel: string,
): { spinner: Spinner | null; onProgress: (event: ProgressEvent) => void } {
  const spinner = !ctx.values.json && ctx.interactive ? new Spinner(initialLabel).start() : null;
  const onProgress = (event: ProgressEvent) => {
    if (spinner) {
      spinner.update(event.message);
    } else if (!ctx.values.json) {
      ctx.errOut(`  -> [${event.step}] ${event.message}`);
    }
  };
  return { spinner, onProgress };
}

export function formatStorageLabel(
  t: Translator,
  storageBackend: StorageBackend,
  r2FallbackUsed: boolean,
  r2BucketName?: string,
): string {
  if (storageBackend === "r2") {
    return r2BucketName ? `${t("upload.storageR2")} (${r2BucketName})` : t("upload.storageR2");
  }
  return r2FallbackUsed ? style.yellow(t("upload.storageKvFallback")) : t("upload.storageKv");
}
