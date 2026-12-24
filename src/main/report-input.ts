import type { CliErrorCode } from '../shared/types';

/** Commands in the kernel help that are report commands, not agent adapters. */
export const NON_AGENT_COMMANDS = new Set([
  'daily',
  'monthly',
  'weekly',
  'session',
  'blocks',
  'statusline',
  'telemetry',
]);

export const AGENT_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/** Report-input failure carrying a stable code so the renderer can localize it. */
export class ReportInputError extends Error {
  constructor(
    public readonly errorCode: CliErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'ReportInputError';
  }
}

/** Validate a renderer-supplied agent adapter name before using it as an argument. */
export function isValidReportAgentName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== 'all' &&
    AGENT_NAME_PATTERN.test(value) &&
    !NON_AGENT_COMMANDS.has(value)
  );
}
