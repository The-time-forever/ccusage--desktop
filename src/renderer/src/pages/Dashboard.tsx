import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppConfig } from '@shared/types';
import { AVAILABLE_AGENTS, ALL_AGENTS } from '@shared/constants';
import {
  parseReportJson,
  formatCost,
  formatNumber,
  aggregateEntries,
  computeSinceDate,
  filterEntriesBySince,
  extractDetectedAgents,
  type Granularity,
  type AggregatedEntry,
} from '@renderer/utils/chart-helpers';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import BarChart from '@renderer/components/charts/BarChart';
import LineChart from '@renderer/components/charts/LineChart';
import HeatMapChart from '@renderer/components/charts/HeatMapChart';
import SelectDropdown from '@renderer/components/SelectDropdown';
import { useI18n } from '@renderer/i18n';

interface DashboardProps {
  config: AppConfig;
}

type ChartView = 'trend' | 'model';

const GRANULARITIES: Granularity[] = ['daily', 'weekly', 'monthly'];

/** Fixed sliding window for the Heat Map: last 12 months (365 days). */
const HEATMAP_WINDOW_DAYS = 365;

export default function Dashboard({ config }: DashboardProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [quickAgent, setQuickAgent] = useState(config.defaultAgent || ALL_AGENTS);
  const [granularity, setGranularity] = useState<Granularity>('daily');
  const [chartView, setChartView] = useState<ChartView>('trend');

  const granularityLabels: Record<Granularity, string> = {
    daily: t('dashboard.granularity.daily'),
    weekly: t('dashboard.granularity.weekly'),
    monthly: t('dashboard.granularity.monthly'),
  };

  // Sliding window for Trend/Bar charts: compute the --since date from the
  // selected granularity.
  // Daily: 30 days, Weekly: 182 days (26 weeks), Monthly: 365 days (12 months).
  const sinceDate = useMemo(() => computeSinceDate(granularity), [granularity]);

  // Fetch daily data from the CLI scoped to the granularity window.
  // When agent is 'all', we omit the agent parameter to get combined data.
  const reportOptions = useMemo(
    () => ({
      agent: quickAgent === ALL_AGENTS ? undefined : quickAgent,
      period: 'daily' as const,
      json: true,
      since: sinceDate
    }),
    [quickAgent, sinceDate]
  );

  const { result: dailyResult, loading, lastUpdatedLabel, refresh } = useCachedReport(reportOptions);

  // --- Heat Map: independent data fetch (fixed 12-month window) ---
  const heatmapSinceDate = useMemo(() => {
    const dt = new Date();
    dt.setDate(dt.getDate() - HEATMAP_WINDOW_DAYS);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const heatmapReportOptions = useMemo(
    () => ({ period: 'daily' as const, json: true, since: heatmapSinceDate }),
    [heatmapSinceDate]
  );

  const { result: heatmapResult, loading: heatmapLoading, lastUpdatedLabel: heatmapLastUpdatedLabel, refresh: refreshHeatmap } = useCachedReport(heatmapReportOptions, false);

  const heatmapParsed = useMemo(() => {
    if (!heatmapResult?.success || !heatmapResult.stdout) return null;
    return parseReportJson(heatmapResult.stdout);
  }, [heatmapResult]);

  const heatmapEntries = useMemo(() => {
    if (!heatmapParsed) return [];
    return filterEntriesBySince(heatmapParsed.allEntries, heatmapSinceDate);
  }, [heatmapParsed, heatmapSinceDate]);

  // Dynamically discovered agent list from the all-agent Heat Map data.
  // Falls back to the hardcoded list when Heat Map data has not been loaded yet.
  // Prepend 'all' option to allow viewing combined data across all agents.
  const detectedAgents = useMemo(() => {
    const agentList = (!heatmapParsed || heatmapEntries.length === 0)
      ? [...AVAILABLE_AGENTS]
      : (() => {
          const agents = extractDetectedAgents(heatmapParsed.allEntries);
          return agents.length > 0 ? agents : [...AVAILABLE_AGENTS];
        })();
    return [ALL_AGENTS, ...agentList] as readonly string[];
  }, [heatmapParsed, heatmapEntries]);

  // Ensure quickAgent stays valid when the dynamic list changes
  useEffect(() => {
    if (detectedAgents.length > 0 && !detectedAgents.includes(quickAgent)) {
      setQuickAgent(ALL_AGENTS);
    }
  }, [detectedAgents, quickAgent]);

  // --- Trend / Bar chart data (granularity-scoped) ---
  const parsed = useMemo(() => {
    if (!dailyResult?.success || !dailyResult.stdout) return null;
    return parseReportJson(dailyResult.stdout);
  }, [dailyResult]);

  // Apply a client-side safety-net filter in case the CLI returns entries
  // outside the window (some adapters may ignore --since).
  const filteredEntries = useMemo(() => {
    if (!parsed) return [];
    return filterEntriesBySince(parsed.allEntries, sinceDate);
  }, [parsed, sinceDate]);

  // Aggregate filtered entries into the selected granularity (for Trend/Bar).
  const aggregated: AggregatedEntry[] = useMemo(() => {
    if (filteredEntries.length === 0) return [];
    return aggregateEntries(filteredEntries, granularity);
  }, [filteredEntries, granularity]);

  useEffect(() => {
    if (detectedAgents.length > 0 && !detectedAgents.includes(quickAgent)) {
      setQuickAgent(ALL_AGENTS);
    }
  }, [detectedAgents, quickAgent]);

  // Compute windowed totals from the filtered entries so stats stay consistent
  // with the charts (which also use the filtered/aggregated data).
  const windowTotals = useMemo(() => {
    let totalTokens = 0;
    let totalCost = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheCreationTokens = 0;

    for (const e of filteredEntries) {
      totalTokens += e.totalTokens ?? 0;
      totalCost += (e.totalCost ?? 0) || (e.costUSD ?? 0);
      inputTokens += e.inputTokens ?? 0;
      outputTokens += e.outputTokens ?? 0;
      cacheReadTokens += e.cacheReadTokens ?? 0;
      cacheCreationTokens += e.cacheCreationTokens ?? 0;
    }

    // Prompt-side tokens: fresh input + cache writes + cache reads. The hit
    // rate is the share of that volume served from the read cache.
    const promptTokens = inputTokens + cacheReadTokens + cacheCreationTokens;

    return {
      totalTokens,
      totalCost,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheHitRate: promptTokens > 0 ? (cacheReadTokens / promptTokens) * 100 : null,
    };
  }, [filteredEntries]);

  const hasData = aggregated.length > 0;

  const cacheHitLabel = windowTotals.cacheHitRate === null
    ? '—'
    : `${windowTotals.cacheHitRate.toFixed(1)}%`;

  // Window label for stats display, e.g. "Last 30 days"
  const windowLabel = useMemo(() => {
    switch (granularity) {
      case 'daily': return t('dashboard.window.daily');
      case 'weekly': return t('dashboard.window.weekly');
      case 'monthly': return t('dashboard.window.monthly');
    }
  }, [granularity, t]);

  // Convert AggregatedEntry[] back to a shape the chart components accept.
  // The chart components only read `date`, `totalTokens`, `totalCost`,
  // `modelBreakdowns`, and `modelsUsed`, all of which AggregatedEntry carries.
  const chartEntries = aggregated as unknown as import('@shared/report-types').DayEntry[];

  // End date of the sliding window is today. Together with `sinceDate`,
  // this defines the full date range that charts should render — including
  // days with zero usage — so the x-axis stays uniformly spaced.
  const toDate = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  return (
    <>
      <div className="content-header">
        <h1>{t('dashboard.title')}</h1>
        <p>{t('dashboard.subtitle')}</p>
      </div>
      <div className="content-body">
        {/* Stats row */}
        <div className="stats-grid dashboard-stats">
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.totalCost')}</div>
            <div className="stat-value">{formatCost(windowTotals.totalCost)}</div>
            <div className="stat-change">{windowLabel}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.totalTokens')}</div>
            <div className="stat-value">{formatNumber(windowTotals.totalTokens)}</div>
            <div className="stat-change">{windowLabel}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.dataPoints')}</div>
            <div className="stat-value">{aggregated.length}</div>
            <div className="stat-change">{granularityLabels[granularity]}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.inputTokens')}</div>
            <div className="stat-value">{formatNumber(windowTotals.inputTokens)}</div>
            <div className="stat-change">{windowLabel}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.outputTokens')}</div>
            <div className="stat-value">{formatNumber(windowTotals.outputTokens)}</div>
            <div className="stat-change">{windowLabel}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">{t('dashboard.cacheHitRate')}</div>
            <div className="stat-value">{cacheHitLabel}</div>
            <div className="stat-change">
              {windowTotals.cacheHitRate === null
                ? windowLabel
                : t('dashboard.cacheHitDetail', { tokens: formatNumber(windowTotals.cacheReadTokens) })}
            </div>
          </div>
        </div>

        {/* Granularity + refresh controls */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.usageOverview')}</div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {lastUpdatedLabel && (
                <span className="cache-timestamp">{t('common.updated', { time: lastUpdatedLabel })}</span>
              )}
              <button
                className="btn btn-outline btn-sm"
                onClick={refresh}
                disabled={loading}
                title={t('dashboard.refreshData')}
              >
                {loading ? (
                  <span className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} />
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: '14px', height: '14px' }}>
                    <path d="M21 12a9 9 0 1 1-3-6.7" />
                    <path d="M21 3v6h-6" />
                  </svg>
                )}
                {t('common.refresh')}
              </button>
              <SelectDropdown
                options={detectedAgents}
                value={quickAgent}
                onChange={setQuickAgent}
                align="right"
                formatLabel={(value) => value === ALL_AGENTS ? t('common.allAgents') : value}
              />
            </div>
          </div>

          {/* Global granularity segmented control */}
          <div className="granularity-tabs" role="tablist">
            {GRANULARITIES.map((g) => (
              <button
                key={g}
                role="tab"
                aria-selected={granularity === g}
                className={`granularity-tab ${granularity === g ? 'active' : ''}`}
                onClick={() => setGranularity(g)}
              >
                {granularityLabels[g]}
              </button>
            ))}
          </div>

          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div className="spinner" />
            </div>
          ) : !hasData ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>{t('dashboard.noData.title')}</h3>
              <p>{t('dashboard.noData.body')}</p>
            </div>
          ) : (
            <div>
              {/* View switcher for the main chart area */}
              <div className="chart-view-tabs">
                <button
                  className={`chart-view-tab ${chartView === 'trend' ? 'active' : ''}`}
                  onClick={() => setChartView('trend')}
                >
                  {t('dashboard.trend')}
                </button>
                <button
                  className={`chart-view-tab ${chartView === 'model' ? 'active' : ''}`}
                  onClick={() => setChartView('model')}
                >
                  {t('dashboard.byModel')}
                </button>
              </div>

              {/* Main chart — expands to full width */}
              <div className="chart-main">
                {chartView === 'trend' && (
                  <LineChart
                    entries={chartEntries}
                    height={360}
                    fromDate={sinceDate}
                    toDate={toDate}
                    granularity={granularity}
                  />
                )}
                {chartView === 'model' && (
                  <BarChart
                    entries={chartEntries}
                    height={360}
                    title={t('chart.tokenUsageByModel', { granularity: granularityLabels[granularity] })}
                    fromDate={sinceDate}
                    toDate={toDate}
                    granularity={granularity}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Token Density Heat Map — independent card, fixed 12-month window */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.heatmap.title')}</div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {heatmapLastUpdatedLabel && (
                <span className="cache-timestamp">{t('common.updated', { time: heatmapLastUpdatedLabel })}</span>
              )}
              <button
                className="btn btn-outline btn-sm"
                onClick={refreshHeatmap}
                disabled={heatmapLoading}
                title={t('dashboard.heatmap.refresh')}
              >
                {heatmapLoading ? (
                  <span className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} />
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: '14px', height: '14px' }}>
                    <path d="M21 12a9 9 0 1 1-3-6.7" />
                    <path d="M21 3v6h-6" />
                  </svg>
                )}
                {t('common.refresh')}
              </button>
              <div style={{ textAlign: 'right', marginLeft: '8px' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dashboard.heatmap.last12Months')}</span>
                <br />
                <span style={{ fontSize: 11, color: 'var(--text-muted)', opacity: 0.7 }}>{t('dashboard.heatmap.allAgents')}</span>
              </div>
            </div>
          </div>
          {heatmapLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div className="spinner" />
            </div>
          ) : !heatmapResult ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
              </div>
              <h3>{t('dashboard.heatmap.loadTitle')}</h3>
              <p>{t('dashboard.heatmap.loadBody')}</p>
              <button
                className="btn btn-outline btn-sm"
                style={{ marginTop: '12px' }}
                onClick={refreshHeatmap}
              >
                {t('common.loadData')}
              </button>
            </div>
          ) : heatmapEntries.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>{t('dashboard.heatmap.noDataTitle')}</h3>
              <p>{t('dashboard.heatmap.noDataBody')}</p>
            </div>
          ) : (
            <HeatMapChart
              entries={heatmapEntries}
              height={200}
              fromDate={heatmapSinceDate}
              toDate={toDate}
            />
          )}
        </div>

        {/* Quick actions */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.quickActions')}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <button className="btn btn-secondary" onClick={() => navigate('/reports')}>
              {t('dashboard.generateReport')}
            </button>
            <button className="btn btn-secondary" onClick={() => navigate('/agents')}>
              {t('dashboard.manageAgents')}
            </button>
            <button className="btn btn-secondary" onClick={() => navigate('/settings')}>
              {t('dashboard.configureApp')}
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => window.electronAPI.app.openExternal('https://ccusage.com/guide/getting-started')}
            >
              {t('common.documentation')}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
