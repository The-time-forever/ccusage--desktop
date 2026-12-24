import { useEffect, useState } from 'react';
import { AVAILABLE_AGENTS } from '@shared/constants';
import { normalizeSupportedAgents } from '@renderer/utils/agent-ranking';

let cachedSupportedAgents: string[] | null = null;
let pendingSupportedAgents: Promise<string[]> | null = null;
let supportedAgentsEpoch = 0;

/** Drop the cached kernel-supported agents (e.g. after changing the CLI binary). */
export function clearSupportedAgentsCache(): void {
  supportedAgentsEpoch += 1;
  cachedSupportedAgents = null;
  pendingSupportedAgents = null;
}

/**
 * Kernel-supported agent list, fetched once per renderer session. Failures
 * fall back to the static list and are cached too so re-renders never retry
 * the IPC on every render.
 */
export function loadSupportedAgents(): Promise<string[]> {
  if (cachedSupportedAgents) return Promise.resolve(cachedSupportedAgents);
  if (pendingSupportedAgents) return pendingSupportedAgents;

  const epoch = supportedAgentsEpoch;
  const request =
    typeof window !== 'undefined' && window.electronAPI?.cli?.getAvailableAgents
      ? window.electronAPI.cli.getAvailableAgents()
      : Promise.resolve<string[]>([...AVAILABLE_AGENTS]);

  const pending = request
    .then((list) => normalizeSupportedAgents(list, { fallbackWhenEmpty: true }))
    .catch(() => [...AVAILABLE_AGENTS])
    .then((agents) => {
      if (epoch === supportedAgentsEpoch) {
        cachedSupportedAgents = agents;
        pendingSupportedAgents = null;
      }
      return agents;
    });

  pendingSupportedAgents = pending;
  return pending;
}

/** Cached supported agents for rendering the dashboard ranking meta. */
export function useSupportedAgents(): string[] {
  const [agents, setAgents] = useState<string[]>(
    () => cachedSupportedAgents ?? [...AVAILABLE_AGENTS]
  );

  useEffect(() => {
    if (cachedSupportedAgents) {
      setAgents(cachedSupportedAgents);
      return;
    }
    let active = true;
    void loadSupportedAgents().then((list) => {
      if (active) setAgents(list);
    });
    return () => {
      active = false;
    };
  }, []);

  return agents;
}
