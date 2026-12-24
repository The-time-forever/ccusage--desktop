import { useI18n } from '@renderer/i18n';
import { formatCost, formatNumber } from '@renderer/utils/chart-helpers';
import {
  formatCacheHitRate,
  formatExactCost,
  formatFieldValue,
  type CacheHitRate,
  type NumericField,
} from '@renderer/utils/day-detail';
import DetailMetric from './DetailMetric';
import ReportWarningState from './ReportWarningState';

export interface DetailSummaryData {
  totalTokens: NumericField;
  cost: NumericField;
  inputTokens: NumericField;
  outputTokens: NumericField;
  cacheReadTokens: NumericField;
  cacheCreationTokens: NumericField;
  cacheHitRate: CacheHitRate;
}

export interface DetailSummaryGridProps {
  detail: DetailSummaryData;
  activeDays?: number;
}

export function DetailSummaryGrid({ detail, activeDays }: DetailSummaryGridProps) {
  const {
    totalTokens,
    cost,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    cacheHitRate,
  } = detail;
  const { t } = useI18n();
  const missing = t('common.notAvailable');
  const cacheHitHint =
    cacheHitRate.status === 'missingFields'
      ? t('dashboard.breakdown.cacheHitMissing')
      : cacheHitRate.status === 'noPromptTokens'
        ? t('dashboard.breakdown.cacheHitNoPrompt')
        : undefined;

  return (
    <div className="detail-summary-grid">
      <DetailMetric
        label={t('dashboard.metric.totalTokens')}
        value={formatFieldValue(totalTokens, formatNumber, missing)}
        valueTitle={totalTokens.present ? formatNumber(totalTokens.value) : undefined}
      />
      <DetailMetric
        label={t('dashboard.metric.estimatedCost')}
        value={formatFieldValue(cost, formatCost, missing)}
        valueTitle={cost.present ? formatExactCost(cost.value) : undefined}
      />
      <DetailMetric
        label={t('dashboard.metric.input')}
        value={formatFieldValue(inputTokens, formatNumber, missing)}
      />
      <DetailMetric
        label={t('dashboard.metric.output')}
        value={formatFieldValue(outputTokens, formatNumber, missing)}
      />
      <DetailMetric
        label={t('dashboard.metric.cacheRead')}
        value={formatFieldValue(cacheReadTokens, formatNumber, missing)}
      />
      <DetailMetric
        label={t('dashboard.metric.cacheWrite')}
        value={formatFieldValue(cacheCreationTokens, formatNumber, missing)}
      />
      <DetailMetric
        label={t('dashboard.metric.cacheHitRate')}
        value={formatCacheHitRate(cacheHitRate, missing)}
        hint={cacheHitHint}
      />
      {activeDays !== undefined && (
        <DetailMetric
          label={t('dashboard.metric.activeDays')}
          value={formatNumber(activeDays)}
        />
      )}
    </div>
  );
}

export interface DetailSummaryProps extends DetailSummaryGridProps {
  hasMissingPricing: boolean;
  unpricedModels: string[];
}

export function DetailSummary({
  detail,
  activeDays,
  hasMissingPricing,
  unpricedModels,
}: DetailSummaryProps) {
  const { t } = useI18n();

  return (
    <>
      <DetailSummaryGrid detail={detail} activeDays={activeDays} />
      <p className="breakdown-formula">{t('dashboard.breakdown.cacheHitFormula')}</p>
      {hasMissingPricing && (
        <div className="report-warning-stack">
          <ReportWarningState
            title={t('reportWarning.pricing.title')}
            detail={t('reportWarning.pricing.detail')}
            models={unpricedModels}
          />
        </div>
      )}
    </>
  );
}
