import { useI18n } from '@renderer/i18n';
import { formatDisplayDate } from '@renderer/i18n/format';
import type { DayDetail } from '@renderer/utils/day-detail';
import { getTodayLocalDate } from '@renderer/utils/date-range';
import DayDetailContent from './DayDetailContent';
import Modal from './Modal';

interface DayDetailDialogProps {
  detail: DayDetail;
  onClose: () => void;
}

export default function DayDetailDialog({ detail, onClose }: DayDetailDialogProps) {
  const { t, language } = useI18n();
  const dateLabel = formatDisplayDate(language, detail.date);
  const title =
    detail.date === getTodayLocalDate()
      ? t('dashboard.dayDetail.todayTitle')
      : t('dashboard.dayDetail.title');

  return (
    <Modal title={title} subtitle={dateLabel} onClose={onClose}>
      <DayDetailContent detail={detail} />
    </Modal>
  );
}
