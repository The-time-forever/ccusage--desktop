import { useI18n } from '@renderer/i18n';

interface ReportErrorStateProps {
  message: string;
  detail: string;
  retrying?: boolean;
  onRetry: () => void;
}

export default function ReportErrorState({
  message,
  detail,
  retrying = false,
  onRetry,
}: ReportErrorStateProps) {
  const { t } = useI18n();

  return (
    <div className="alert alert-error dashboard-alert" role="alert">
      <div className="dashboard-alert-body">
        <span className="dashboard-alert-title">{message}</span>
        <span className="dashboard-alert-detail">{detail}</span>
      </div>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={onRetry}
        disabled={retrying}
      >
        {retrying && (
          <span className="spinner" style={{ width: '12px', height: '12px', borderWidth: '2px' }} />
        )}
        {t('common.retry')}
      </button>
    </div>
  );
}
