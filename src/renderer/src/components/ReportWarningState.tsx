import { useI18n } from '@renderer/i18n';

interface ReportWarningStateProps {
  title: string;
  detail?: string;
  /** Raw external diagnostics (e.g. CLI stderr); rendered verbatim, not translated. */
  diagnostics?: string[];
  /** Model names missing pricing data. */
  models?: string[];
  role?: 'status' | 'alert';
}

const MAX_VISIBLE_MODELS = 8;

export default function ReportWarningState({
  title,
  detail,
  diagnostics,
  models,
  role = 'status',
}: ReportWarningStateProps) {
  const { t } = useI18n();
  const visibleModels = models ? models.slice(0, MAX_VISIBLE_MODELS) : [];
  const hiddenModelCount = models ? Math.max(0, models.length - MAX_VISIBLE_MODELS) : 0;

  return (
    <div className="alert alert-warning dashboard-alert report-warning-alert" role={role}>
      <div className="dashboard-alert-body">
        <span className="dashboard-alert-title">{title}</span>
        {detail && <span className="dashboard-alert-detail">{detail}</span>}
        {visibleModels.length > 0 && (
          <span className="dashboard-alert-detail">
            {t('reportWarning.pricing.models', { models: visibleModels.join(', ') })}
            {hiddenModelCount > 0
              ? ` ${t('reportWarning.pricing.moreModels', { count: hiddenModelCount })}`
              : ''}
          </span>
        )}
        {diagnostics && diagnostics.length > 0 && (
          <div className="report-warning-diagnostics">
            {diagnostics.map((text, index) => (
              <pre key={`${index}-${text.slice(0, 32)}`}>{text}</pre>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
