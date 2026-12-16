#!/usr/bin/env node
/**
 * Dedicated standalone binary entrypoint for `bun build --compile`.
 * Ensures `runCliAsMain` runs exactly once regardless of virtual `$bunfs` paths.
 */

import { runCliAsMain } from "./index.ts";

runCliAsMain();
