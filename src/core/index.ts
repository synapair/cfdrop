/**
 * Public entry point of the cfdrop Core SDK.
 *
 * Import from here when integrating cfdrop into:
 * - CLI tools (`src/cli/index.ts`)
 * - Desktop GUIs (Electron / Tauri)
 * - Web UIs / local dashboards
 */

export {
  CloudflareApiError,
  CloudflareClient,
  getR2DashboardUrl,
  isR2NotEnabledError,
  type CloudflareAccountInfo,
  type CloudflareApiErrorItem,
  type CloudflareClientOptions,
  type ConnectionCheckResult,
  type KvKeyEntry,
  type KvNamespaceInfo,
  type R2BucketInfo,
  type WorkerBinding,
  type WorkerDeployMetadata,
  type WorkerScriptInfo,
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

export {
  appendUploadHistory,
  clearUploadHistory,
  getUploadHistoryPath,
  loadUploadHistory,
  removeUploadHistoryEntry,
  saveUploadHistory,
} from "./history.ts";

export { CfDropCoreService, type CoreServiceOptions } from "./service.ts";

export * from "../shared/index.ts";
