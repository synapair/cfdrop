/**
 * Lightweight asynchronous access tracker stored in Workers KV via `ctx.waitUntil`.
 */

import { DEFAULTS } from "../shared/constants.ts";
import { KV_PREFIX } from "../shared/types.ts";
import type { FileMetadata, TrackerEvent, TrackerSummary } from "../shared/types.ts";
import type { WorkerEnv, WorkersRequest } from "./types.ts";

function generateShortId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function recordAccess(
  env: WorkerEnv,
  request: WorkersRequest,
  meta: FileMetadata,
): Promise<void> {
  const now = new Date();
  const country = request.cf?.country ?? request.headers.get("CF-IPCountry") ?? "XX";
  const region = request.cf?.region ?? undefined;
  const colo = request.cf?.colo ?? undefined;
  const userAgent = request.headers.get("User-Agent")?.slice(0, 256) ?? undefined;
  const referer = request.headers.get("Referer")?.slice(0, 512) ?? undefined;

  const event: TrackerEvent = {
    accessedAt: now.toISOString(),
    slug: meta.slug,
    method: request.method,
    country,
    ...(region ? { region } : {}),
    ...(colo ? { colo } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(referer ? { referer } : {}),
  };

  // 1. Write collision-free individual event log with automatic 30-day KV TTL.
  const eventKey = `${KV_PREFIX.TRACK_EVENT}${meta.slug}:${now.getTime()}-${generateShortId()}`;
  await env.META_KV.put(eventKey, JSON.stringify(event), {
    expirationTtl: DEFAULTS.TRACK_EVENT_TTL_SECONDS,
  });

  // 2. Best-effort update of aggregated summary record for instant stats retrieval.
  const summaryKey = `${KV_PREFIX.TRACK_SUMMARY}${meta.slug}`;
  const existing = await env.META_KV.get<TrackerSummary>(summaryKey, "json");

  const countries: Record<string, number> = existing?.countries ? { ...existing.countries } : {};
  countries[country] = (countries[country] ?? 0) + 1;

  const recent = [event, ...(existing?.recent ?? [])].slice(
    0,
    DEFAULTS.TRACK_SUMMARY_RECENT_LIMIT,
  );

  const summary: TrackerSummary = {
    slug: meta.slug,
    totalViews: (existing?.totalViews ?? 0) + 1,
    lastAccessedAt: event.accessedAt,
    countries,
    recent,
  };

  await env.META_KV.put(summaryKey, JSON.stringify(summary));
}
