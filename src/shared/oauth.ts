/** What the CLI and the web app must agree on for `cfdrop login --remote`. */

/** Registered as a redirect URI of CF Drop's OAuth client. Served by `src/web/worker.ts`. */
export const HOSTED_OAUTH_CALLBACK_URL = "https://cfdrop.synapair.com/api/auth/oauth/callback";

/** Marks sign-ins started in the CLI: the callback page shows their code instead of using it. */
export const CLI_STATE_PREFIX = "cli.";
