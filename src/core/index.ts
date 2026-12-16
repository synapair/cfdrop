/**
 * Public entry point of the cf-drop Core SDK.
 *
 * Import from here when integrating cf-drop into:
 * - CLI tools (`src/cli/index.ts`)
 * - Desktop GUIs (Electron / Tauri)
 * - Web UIs / local dashboards
 */

export {
  CloudflareApiError,
  CloudflareClient,
  type CloudflareAccountInfo,
  type CloudflareApiErrorItem,
  type CloudflareClientOptions,
  type ConnectionCheckResult,
  type KvKeyEntry,
  type KvNamespaceInfo,
  type R2BucketInfo,
  type WorkerBinding,
  type WorkerDeployMetadata,
} from "./cloudflare-client.ts";

export {
  assertCredentials,
  findProjectConfigPath,
  getGlobalConfigPath,
  loadConfig,
  resolveValidAuthConfig,
  saveConfigFile,
  type LoadConfigOptions,
} from "./config.ts";

export {
  CF_OAUTH_DEFAULTS,
  deleteOAuthTokens,
  discoverOAuthEndpoints,
  generatePkcePair,
  getOAuthTokenPath,
  isTokenExpiringSoon,
  loadOAuthTokens,
  loginWithBrowserPkce,
  loginWithDeviceFlow,
  logoutOAuth,
  refreshOAuthTokens,
  saveOAuthTokens,
  type BrowserPkceLoginOptions,
  type DeviceCodePromptInfo,
  type DeviceFlowLoginOptions,
  type OAuthEndpoints,
  type OAuthLoginCommonOptions,
  type PkcePair,
} from "./oauth.ts";

export {
  deployGateway,
  resolveWorkerBaseUrl,
  type DeployGatewayOptions,
  type DeployGatewayResult,
} from "./deploy.ts";

export {
  deleteFile,
  getFileStats,
  listFiles,
  uploadFile,
  uploadFileFromPath,
  type UploadFileInput,
  type UploadFileResult,
} from "./uploader.ts";

export {
  generateGatewayWorker,
  type GeneratedWorkerBundle,
  type GenerateWorkerOptions,
} from "./worker-generator.ts";

export * from "../shared/types.ts";
export * from "../shared/i18n.ts";
export * from "../shared/crypto.ts";
export * from "../shared/mime.ts";
export * from "../shared/parse.ts";
