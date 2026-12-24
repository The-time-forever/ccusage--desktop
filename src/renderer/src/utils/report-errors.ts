/**
 * Shared report failure presentation and load-status derivation used by all
 * report-consuming pages. Keeps error-code mapping and localized diagnostics in
 * one place so Dashboard and Reports describe the same failure identically.
 */
import type { TranslationKey, Translator } from '@shared/i18n';
import type { CliErrorCode, CliExecutionResult } from '@shared/types';
import type { ReportFailure } from './report-query-state';

export type ReportLoadStatus = 'loading' | 'error' | 'ready';
export type ReportIdleLoadStatus = ReportLoadStatus | 'idle';

const ERROR_CODE_KEYS: Record<CliErrorCode, TranslationKey> = {
  invalidAgent: 'reportError.invalidAgent',
  invalidPeriod: 'reportError.invalidPeriod',
  invalidOptions: 'reportError.invalidOptions',
  unsupportedAgent: 'reportError.unsupportedAgent',
};

const MAX_DIAGNOSTIC_LENGTH = 400;

function compactDiagnostic(message: string): string {
  return message.length > MAX_DIAGNOSTIC_LENGTH
    ? `${message.slice(0, MAX_DIAGNOSTIC_LENGTH)}…`
    : message;
}

/**
 * Turn a report failure into a localized, user-facing description while
 * keeping genuine CLI diagnostics (stderr / exception message) visible.
 */
export function describeReportFailure(
  error: ReportFailure | CliExecutionResult | null,
  t: Translator
): string {
  if (!error) return t('reportError.invalidJson');
  if ('failureKind' in error && error.failureKind === 'invalidOutput') {
    return t('reportError.invalidJson');
  }
  if (error.errorCode) {
    const key = ERROR_CODE_KEYS[error.errorCode];
    if (key) return t(key);
  }
  if (!error.success) {
    if ('failureKind' in error && error.failureKind === 'exception') {
      const message = error.stderr.trim();
      if (!message) return t('reportError.requestFailed');
      return `${t('reportError.requestFailed')}: ${compactDiagnostic(message)}`;
    }
    const exit = t('reportError.exitCode', { code: error.exitCode });
    const stderr = error.stderr.trim();
    if (!stderr) return exit;
    return `${exit}: ${compactDiagnostic(stderr)}`;
  }
  return t('reportError.invalidJson');
}

export function deriveReportStatus(
  result: CliExecutionResult | null,
  parsed: boolean,
  loading: boolean,
  error: ReportFailure | null
): ReportLoadStatus {
  if (parsed && result?.success) return 'ready';
  if (loading) return 'loading';
  if (error || result) return 'error';
  return 'loading';
}

export function deriveIdleReportStatus(
  result: CliExecutionResult | null,
  parsed: boolean,
  loading: boolean,
  error: ReportFailure | null
): ReportIdleLoadStatus {
  if (parsed && result?.success) return 'ready';
  if (loading) return 'loading';
  if (error || result) return 'error';
  return 'idle';
}
