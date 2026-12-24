import type { ReportCapabilities, ReportPeriod } from '@shared/types';
import { createFallbackReportCapabilities } from '@shared/constants';

const capabilityCache = new Map<string, ReportCapabilities>();
const inflight = new Map<string, Promise<ReportCapabilities>>();
/** Bumped on every cache clear so older in-flight requests cannot repopulate it. */
let cacheEpoch = 0;

/** Drop cached/in-flight renderer capabilities (e.g. after changing the CLI binary). */
export function clearReportCapabilityCache(): void {
  cacheEpoch += 1;
  capabilityCache.clear();
  inflight.clear();
}

export function reportCapabilityKey(
  agent: string | undefined,
  period: ReportPeriod | string
): string {
  return `${agent ?? ''}|${period}`;
}

/**
 * Return the cached capability for exactly `[agent, period]`. Never aliases a
 * capability returned for one requested period (whose `period` may be a
 * fallback default when the requested period is unsupported) onto another key.
 */
export function getCachedReportCapabilities(
  agent: string | undefined,
  period: ReportPeriod | string
): ReportCapabilities | undefined {
  return capabilityCache.get(reportCapabilityKey(agent, period));
}

/**
 * Ask the main process for the command capabilities of `[agent] [period]`.
 * Results (including the conservative fallback) are cached per requested
 * agent/period so switching controls back and forth does not re-query the CLI
 * help. Requests for the same key are deduplicated while in flight.
 */
export function loadReportCapabilities(
  agent: string | undefined,
  period: ReportPeriod
): Promise<ReportCapabilities> {
  const key = reportCapabilityKey(agent, period);
  const cached = capabilityCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = inflight.get(key);
  if (existing) return existing;

  const epoch = cacheEpoch;
  const request = window.electronAPI.cli
    .getReportCapabilities(agent, period)
    .catch(() => createFallbackReportCapabilities(agent, period))
    .then((capabilities) => {
      if (epoch === cacheEpoch) {
        capabilityCache.set(key, capabilities);
      }
      return capabilities;
    })
    .finally(() => {
      // Only clear our own in-flight entry, and only if it belongs to the
      // current epoch so a post-clear request is never removed prematurely.
      if (epoch === cacheEpoch && inflight.get(key) === request) {
        inflight.delete(key);
      }
    });

  inflight.set(key, request);
  return request;
}
