import { useI18n } from '@renderer/i18n';
import { formatDisplayDate } from '@renderer/i18n/format';
import { formatCost, formatNumber } from '@renderer/utils/chart-helpers';
import {
  formatCacheHitRate,
  formatExactCost,
  formatFieldValue,
  type MonthDetail,
} from '@renderer/utils/day-detail';
import DetailMetric from './DetailMetric';
import Modal from './Modal';
import ReportWarningState from './ReportWarningState';

interface MonthDetailDialogProps {
  detail: MonthDetail;
  onClose: () => void;
  onSelectDay: (date: string) => void;
}

export default function MonthDetailDialog({
  detail,
  onClose,
  onSelectDay,
}: MonthDetailDialogProps) {
  const { t, language } = useI18n();
  const missing = t('common.notAvailable');
  const rangeLabel = `${formatDisplayDate(language, detail.monthStart)} – ${formatDisplayDate(
    language,
    detail.monthEnd
  )}`;
  const cacheHitHint =
    detail.cacheHitRate.status === 'missingFields'
      ? t('dashboard.breakdown.cacheHitMissing')
      : detail.cacheHitRate.status === 'noPromptTokens'
        ? t('dashboard.breakdown.cacheHitNoPrompt')
        : undefined;

  return (
    <Modal title={t('dashboard.monthDetail.title')} subtitle={rangeLabel} onClose={onClose}>
      <div className="detail-summary-grid">
        <DetailMetric
          label={t('dashboard.metric.totalTokens')}
          value={formatFieldValue(detail.totalTokens, formatNumber, missing)}
        />
        <DetailMetric
          label={t('dashboard.metric.estimatedCost')}
          value={formatFieldValue(detail.cost, formatCost, missing)}
          valueTitle={detail.cost.present ? formatExactCost(detail.cost.value) : undefined}
        />
        <DetailMetric
          label={t('dashboard.metric.input')}
          value={formatFieldValue(detail.inputTokens, formatNumber, missing)}
        />
        <DetailMetric
          label={t('dashboard.metric.output')}
          value={formatFieldValue(detail.outputTokens, formatNumber, missing)}
        />
        <DetailMetric
          label={t('dashboard.metric.cacheRead')}
          value={formatFieldValue(detail.cacheReadTokens, formatNumber, missing)}
        />
        <DetailMetric
          label={t('dashboard.metric.cacheWrite')}
          value={formatFieldValue(detail.cacheCreationTokens, formatNumber, missing)}
        />
        <DetailMetric
          label={t('dashboard.metric.cacheHitRate')}
          value={formatCacheHitRate(detail.cacheHitRate, missing)}
          hint={cacheHitHint}
        />
        <DetailMetric
          label={t('dashboard.metric.activeDays')}
          value={formatNumber(detail.activeDays)}
        />
      </div>

      <p className="breakdown-formula">{t('dashboard.breakdown.cacheHitFormula')}</p>

      {detail.hasMissingPricing && (
        <div className="report-warning-stack">
          <ReportWarningState
            title={t('reportWarning.pricing.title')}
            detail={t('reportWarning.pricing.detail')}
            models={detail.unpricedModels}
          />
        </div>
      )}

      <h3 className="detail-section-title">{t('dashboard.monthDetail.dailyList')}</h3>
      {detail.days.length === 0 ? (
        <div className="detail-empty">{t('dashboard.monthDetail.noRecord')}</div>
      ) : (
        <div className="detail-day-list">
          {detail.days.map((day) => {
            const dateLabel = formatDisplayDate(language, day.date);
            return (
              <button
                key={day.date}
                type="button"
                className="detail-day-button"
                onClick={() => onSelectDay(day.date)}
                title={t('dashboard.monthDetail.viewDay', { date: dateLabel })}
              >
                <span className="detail-day-date">{dateLabel}</span>
                <span className="detail-day-meta">
                  <span>
                    {formatFieldValue(day.totalTokens, formatNumber, missing)}{' '}
                    {t('chart.tokensUnit')}
                  </span>
                  <span>{formatFieldValue(day.cost, formatCost, missing)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
