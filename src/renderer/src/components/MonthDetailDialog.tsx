import { useI18n } from '@renderer/i18n';
import { formatDisplayDate } from '@renderer/i18n/format';
import { formatCost, formatNumber } from '@renderer/utils/chart-helpers';
import {
  formatFieldValue,
  type MonthDetail,
} from '@renderer/utils/day-detail';
import { DetailSummary } from './DetailSummary';
import Modal from './Modal';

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

  return (
    <Modal title={t('dashboard.monthDetail.title')} subtitle={rangeLabel} onClose={onClose}>
      <DetailSummary
        totalTokens={detail.totalTokens}
        cost={detail.cost}
        inputTokens={detail.inputTokens}
        outputTokens={detail.outputTokens}
        cacheReadTokens={detail.cacheReadTokens}
        cacheCreationTokens={detail.cacheCreationTokens}
        cacheHitRate={detail.cacheHitRate}
        activeDays={detail.activeDays}
        hasMissingPricing={detail.hasMissingPricing}
        unpricedModels={detail.unpricedModels}
      />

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
