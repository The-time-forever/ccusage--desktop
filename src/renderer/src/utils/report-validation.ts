import type { CliExecutionResult } from '@shared/types';
import { parseReportJson } from './chart-helpers';

/** Validator for JSON reports: stdout must parse with the report parser. */
export function isJsonReportResult(result: CliExecutionResult): boolean {
  if (!result.success || !result.stdout) return false;
  return parseReportJson(result.stdout) !== null;
}
