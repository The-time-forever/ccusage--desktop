import type { ReportCapabilities, ReportPeriod } from '@shared/types';
import { createFallbackReportCapabilities } from '@shared/constants';

const capabilityCache = new Map<string, ReportCapabilities>();
const inflight = new Map<string, Promise<ReportCapabilities>>();

export function reportCapabilityKey(
  agent: string | undefined,
  period: ReportPeriod | string
): string {
  return `${agent ?? ''}|${period}`;
}

export function getCachedReportCapabilities(
  agent: string | undefined,
  period: ReportPeriod | string
): ReportCapabilities | undefined {
  return capabilityCache.get(reportCapabilityKey(agent, period));
}

/**
 * Ask the main process for the command capabilities of `[agent] [period]`.
 * Results (including the conservative fallback) are cached per agent/period so
 * switching controls back and forth does not re-query the CLI help.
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

  const request = window.electronAPI.cli
    .getReportCapabilities(agent, period)
    .catch(() => createFallbackReportCapabilities(agent, period))
    .then((capabilities) => {
      capabilityCache.set(key, capabilities);
      const effectiveKey = reportCapabilityKey(agent, capabilities.period);
      if (!capabilityCache.has(effectiveKey)) {
        capabilityCache.set(
          effectiveKey,
          capabilities.period === period
            ? capabilities
            : { ...capabilities, periodSupported: true }
        );
      }
      return capabilities;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, request);
  return request;
}
