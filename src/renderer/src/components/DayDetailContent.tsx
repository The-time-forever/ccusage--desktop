import { useI18n } from '@renderer/i18n';
import { formatCost, formatNumber } from '@renderer/utils/chart-helpers';
import {
  formatCacheHitRate,
  formatExactCost,
  formatFieldValue,
  type DayDetail,
} from '@renderer/utils/day-detail';
import { describeModelTokenCoverage } from '@renderer/utils/model-usage';
import DetailMetric from './DetailMetric';
import ReportWarningState from './ReportWarningState';

interface DayDetailContentProps {
  detail: DayDetail;
}

/** Shared day detail body used by the dialog and the inline single-day view. */
export default function DayDetailContent({ detail }: DayDetailContentProps) {
  const { t } = useI18n();
  const missing = t('common.notAvailable');
  const cacheHitHint =
    detail.cacheHitRate.status === 'missingFields'
      ? t('dashboard.breakdown.cacheHitMissing')
      : detail.cacheHitRate.status === 'noPromptTokens'
        ? t('dashboard.breakdown.cacheHitNoPrompt')
        : undefined;
  const coverageNotice =
    detail.hasRecord && detail.models.length > 0
      ? describeModelTokenCoverage(detail.modelTokenCoverage, t)
      : null;

  return (
    <>
      <div className="detail-summary-grid">
        <DetailMetric
          label={t('dashboard.metric.totalTokens')}
          value={formatFieldValue(detail.totalTokens, formatNumber, missing)}
          valueTitle={
            detail.totalTokens.present ? formatNumber(detail.totalTokens.value) : undefined
          }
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

      <h3 className="detail-section-title">{t('dashboard.dayDetail.models')}</h3>
      {coverageNotice && (
        <p className="detail-coverage-note" role="status">
          {coverageNotice}
        </p>
      )}
      {detail.models.length === 0 ? (
        <div className="detail-empty">
          {detail.hasRecord ? t('dashboard.dayDetail.noModels') : t('dashboard.dayDetail.noRecord')}
        </div>
      ) : (
        <div className="detail-table-wrap">
          <table className="detail-table">
            <thead>
              <tr>
                <th scope="col">{t('dashboard.dayDetail.model')}</th>
                <th scope="col">{t('dashboard.dayDetail.modelTotal')}</th>
                <th scope="col">{t('dashboard.metric.input')}</th>
                <th scope="col">{t('dashboard.metric.output')}</th>
                <th scope="col">{t('dashboard.metric.cacheRead')}</th>
                <th scope="col">{t('dashboard.metric.cacheWrite')}</th>
                <th scope="col">{t('dashboard.dayDetail.modelCost')}</th>
              </tr>
            </thead>
            <tbody>
              {detail.models.map((model) => (
                <tr key={model.modelName}>
                  <td>{model.modelName}</td>
                  <td className="numeric">
                    {formatFieldValue(model.totalTokens, formatNumber, missing)}
                  </td>
                  <td className="numeric">
                    {formatFieldValue(model.inputTokens, formatNumber, missing)}
                  </td>
                  <td className="numeric">
                    {formatFieldValue(model.outputTokens, formatNumber, missing)}
                  </td>
                  <td className="numeric">
                    {formatFieldValue(model.cacheReadTokens, formatNumber, missing)}
                  </td>
                  <td className="numeric">
                    {formatFieldValue(model.cacheCreationTokens, formatNumber, missing)}
                  </td>
                  <td
                    className="numeric"
                    title={model.cost.present ? formatExactCost(model.cost.value) : undefined}
                  >
                    {formatFieldValue(model.cost, formatCost, missing)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
