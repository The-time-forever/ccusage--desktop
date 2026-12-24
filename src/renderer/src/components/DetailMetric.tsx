interface DetailMetricProps {
  label: string;
  value: string;
  valueTitle?: string;
  hint?: string;
}

export default function DetailMetric({ label, value, valueTitle, hint }: DetailMetricProps) {
  return (
    <div className="detail-summary-item">
      <div className="detail-summary-label">{label}</div>
      <div className="detail-summary-value" title={valueTitle}>
        {value}
      </div>
      {hint && <div className="breakdown-hint">{hint}</div>}
    </div>
  );
}
