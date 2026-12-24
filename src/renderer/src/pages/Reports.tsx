import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  AppConfig,
  ReportCapabilities,
  ReportPeriod,
} from '@shared/types';
import { AVAILABLE_AGENTS, ALL_AGENTS, isReportPeriod } from '@shared/constants';
import {
  applyReportAgentChange,
  applyReportPeriodChange,
  buildReportUrlParams,
  getReportCapabilitiesStatus,
  resolveReportRequest,
} from '@shared/report-request';
import {
  parseReportJson,
  formatCost,
  formatNumber,
  extractDetectedAgents,
  computeSinceDate,
  getReportEntries,
  getReportTotals,
  type Granularity,
} from '@renderer/utils/chart-helpers';
import { buildReportTable } from '@renderer/utils/report-table';
import {
  sortReportRows,
  type ReportSortState,
} from '@renderer/utils/report-table-sort';
import { buildReportCsv } from '@renderer/utils/report-table-csv';
import {
  getCachedReportCapabilities,
  loadReportCapabilities,
  reportCapabilityKey,
} from '@renderer/utils/report-capabilities';
import { isJsonReportResult } from '@renderer/utils/report-validation';
import { describeReportFailure } from '@renderer/utils/report-errors';
import {
  collectPartialInputWarnings,
  mergeMissingPricingSummaries,
  summarizeEntryMissingPricing,
} from '@renderer/utils/report-warnings';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import BarChart from '@renderer/components/charts/BarChart';
import LineChart from '@renderer/components/charts/LineChart';
import AgentSwitcher from '@renderer/components/AgentSwitcher';
import SelectDropdown from '@renderer/components/SelectDropdown';
import DatePicker from '@renderer/components/DatePicker';
import ReportErrorState from '@renderer/components/ReportErrorState';
import ReportWarningState from '@renderer/components/ReportWarningState';
import { useI18n } from '@renderer/i18n';

/**
 * Copy a string to the clipboard.
 *
 * In the Electron renderer (sandbox + contextIsolation) `navigator.clipboard`
 * may be unavailable if the window is not focused or on older versions, so we
 * fall back to the legacy `document.execCommand('copy')` path that works
 * reliably in file:// contexts.
 */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-10000px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface ReportsProps {
  config: AppConfig;
}

type TabKey = 'output' | 'json' | 'raw-command' | 'charts' | 'table';

function readInitialPeriod(searchParams: URLSearchParams): ReportPeriod {
  const value = searchParams.get('period');
  return isReportPeriod(value) ? value : 'daily';
}

function EmptyChartIcon() {
  return (
    <div className="empty-state-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3v18h18" />
        <path d="M7 14l3-4 3 3 5-7" />
      </svg>
    </div>
  );
}

export default function Reports(_props: ReportsProps) {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const [agent, setAgent] = useState(searchParams.get('agent') || ALL_AGENTS);
  const [period, setPeriod] = useState<ReportPeriod>(() => readInitialPeriod(searchParams));
  const [since, setSince] = useState(searchParams.get('since') || '');
  const [until, setUntil] = useState(searchParams.get('until') || '');
  const [project, setProject] = useState(searchParams.get('project') || '');
  const [asJson, setAsJson] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('charts');
  const [chartView, setChartView] = useState<'bar' | 'line'>('bar');
  const [sortState, setSortState] = useState<ReportSortState | null>(null);

  // --- Command capability discovery (periods + actually supported flags) ---
  const agentParam = agent === ALL_AGENTS ? undefined : agent;
  const capabilityRequestKey = reportCapabilityKey(agentParam, period);
  const cachedCapabilities = getCachedReportCapabilities(agentParam, period);
  const [resolvedCapabilities, setResolvedCapabilities] = useState<{
    key: string;
    data: ReportCapabilities;
  } | null>(null);
  const capabilities =
    cachedCapabilities ??
    (resolvedCapabilities?.key === capabilityRequestKey ? resolvedCapabilities.data : null);
  const capabilitiesStatus = getReportCapabilitiesStatus(capabilities);

  useEffect(() => {
    if (cachedCapabilities) return;
    let cancelled = false;
    loadReportCapabilities(agentParam, period).then((caps) => {
      if (cancelled) return;
      setResolvedCapabilities({ key: capabilityRequestKey, data: caps });
    });
    return () => {
      cancelled = true;
    };
  }, [agentParam, period, capabilityRequestKey, cachedCapabilities]);

  // Keep local filters aligned with the loaded capability set: switch to the
  // command's safe default period when the requested one is unsupported, and
  // clear filters the command advertises as unavailable.
  useEffect(() => {
    if (!capabilities) return;
    if (!capabilities.periodSupported && capabilities.period !== period) {
      setPeriod(capabilities.period);
    }
    if (!capabilities.options.project) setProject((previous) => (previous ? '' : previous));
    if (!capabilities.options.since) setSince((previous) => (previous ? '' : previous));
    if (!capabilities.options.until) setUntil((previous) => (previous ? '' : previous));
  }, [capabilities, period]);

  // Single source of truth for the sanitized request. Null while capabilities
  // are pending or the requested period is unsupported.
  const request = useMemo(
    () =>
      resolveReportRequest({
        agent,
        period,
        since,
        until,
        project,
        asJson,
        capabilities,
      }),
    [agent, period, since, until, project, asJson, capabilities]
  );

  // Canonicalize the URL once capabilities arrive (resolved or fallback) so
  // unsupported/stale period, project, since or until values never linger.
  useEffect(() => {
    if (!request) return;
    const params = buildReportUrlParams(agent, request);
    const next = new URLSearchParams(params).toString();
    if (searchParams.toString() !== next) {
      setSearchParams(params, { replace: true });
    }
  }, [request, agent, searchParams, setSearchParams]);

  // Reports page never auto-fetches: data is only read when the user clicks
  // "Generate Report" (which calls refresh). Passing null while the request is
  // unavailable disables the query and clears any previous agent's result/error.
  const { result, error, loading, lastUpdatedLabel, refresh } = useCachedReport(
    request?.options ?? null,
    false,
    request?.options.json ? isJsonReportResult : undefined
  );
  // Preserve the previous failure/output view: before a success, the failure
  // result stands in for `result` in the command result/output card.
  const displayResult = result ?? error;

  // --- Agent discovery: fetch all-agent data to populate the Agent dropdown ---
  const agentDiscoverySince = useMemo(() => {
    const d = computeSinceDate('monthly');
    return d;
  }, []);

  const agentDiscoveryOptions = useMemo(
    () => ({ period: 'daily' as const, json: true, since: agentDiscoverySince }),
    [agentDiscoverySince]
  );

  const { result: agentDiscoveryResult } = useCachedReport(
    agentDiscoveryOptions,
    false,
    isJsonReportResult
  );

  const agentDiscoveryParsed = useMemo(() => {
    if (!agentDiscoveryResult?.success || !agentDiscoveryResult.stdout) return null;
    return parseReportJson(agentDiscoveryResult.stdout);
  }, [agentDiscoveryResult]);

  const detectedAgents = useMemo(() => {
    const agentList = !agentDiscoveryParsed
      ? [...AVAILABLE_AGENTS]
      : (() => {
          const agents = extractDetectedAgents(agentDiscoveryParsed.allEntries);
          return agents.length > 0 ? agents : [...AVAILABLE_AGENTS];
        })();
    return [ALL_AGENTS, ...agentList] as readonly string[];
  }, [agentDiscoveryParsed]);

  const updateUrlParams = useCallback(() => {
    if (!request) return;
    setSearchParams(buildReportUrlParams(agent, request));
  }, [agent, request, setSearchParams]);

  const runReport = useCallback(() => {
    if (!request) return;
    updateUrlParams();
    refresh();
    if (!request.options.json) {
      setActiveTab('output');
    } else if (request.effectivePeriod === 'session' || request.effectivePeriod === 'blocks') {
      setActiveTab('table');
    } else {
      setActiveTab('charts');
    }
  }, [request, updateUrlParams, refresh]);

  const handleAgentChange = (nextAgent: string) => {
    const next = applyReportAgentChange(
      { agent, period, since, until, project },
      nextAgent
    );
    setAgent(next.agent);
    setPeriod(next.period);
    setProject(next.project);
    setSortState(null);
  };

  const handlePeriodChange = (nextPeriod: ReportPeriod) => {
    const cached = getCachedReportCapabilities(agentParam, nextPeriod);
    const next = applyReportPeriodChange(
      { agent, period, since, until, project },
      nextPeriod,
      cached
    );
    setPeriod(next.period);
    setProject(next.project);
    setSortState(null);
  };

  // Result-derived views only exist while `request` is non-null; `period` is a
  // render-time placeholder for pending states (the query hook is disabled).
  const effectivePeriod = request?.effectivePeriod ?? period;

  const parsed = useMemo(() => {
    if (!result?.success || !result.stdout) return null;
    return parseReportJson(result.stdout);
  }, [result]);

  const periodEntries = useMemo(
    () => (parsed ? getReportEntries(parsed, effectivePeriod) : []),
    [parsed, effectivePeriod]
  );
  const periodBlocks = useMemo(
    () => (parsed && effectivePeriod === 'blocks' ? parsed.blocks : []),
    [parsed, effectivePeriod]
  );
  const reportRowCount =
    effectivePeriod === 'blocks' ? periodBlocks.length : periodEntries.length;
  const hasReportData = !!parsed && reportRowCount > 0;
  const totals = useMemo(
    () => (parsed ? getReportTotals(parsed, effectivePeriod) : null),
    [parsed, effectivePeriod]
  );

  const partialInputWarnings = useMemo(
    () => collectPartialInputWarnings([result]),
    [result]
  );
  const missingPricing = useMemo(() => {
    if (!parsed) return { hasMissingPricing: false, unpricedModels: [] };
    return mergeMissingPricingSummaries(
      {
        hasMissingPricing: parsed.hasMissingPricing,
        unpricedModels: parsed.unpricedModels,
      },
      summarizeEntryMissingPricing(periodEntries)
    );
  }, [parsed, periodEntries]);

  const modelCount = useMemo(() => {
    const models = new Set<string>();
    if (effectivePeriod === 'blocks') {
      for (const block of periodBlocks) {
        for (const name of block.models ?? []) {
          if (name) models.add(name);
        }
      }
      return models.size;
    }
    for (const entry of periodEntries) {
      const names = [
        ...(entry.modelBreakdowns?.map((item) => item.modelName) ?? []),
        ...(entry.modelsUsed ?? []),
        ...(entry.models ? Object.keys(entry.models) : []),
      ];
      for (const name of names) {
        if (name) models.add(name);
      }
    }
    return models.size;
  }, [effectivePeriod, periodBlocks, periodEntries]);

  const table = useMemo(
    () =>
      parsed
        ? buildReportTable(effectivePeriod, periodEntries, periodBlocks, t)
        : null,
    [parsed, effectivePeriod, periodEntries, periodBlocks, t]
  );

  const activeSort =
    sortState && table?.columns.some((column) => column.key === sortState.key)
      ? sortState
      : null;
  const sortedRows = useMemo(
    () => (table ? sortReportRows(table.rows, table.columns, activeSort) : []),
    [table, activeSort]
  );

  useEffect(() => {
    setSortState(null);
  }, [effectivePeriod, result]);

  // A first-time failure has no successful result to show; bring the user
  // straight to the output/error tab while keeping the failed result card.
  useEffect(() => {
    if (error && !result) {
      setActiveTab('output');
    }
  }, [error, result]);

  const handleSort = (key: string) => {
    setSortState((previous) => {
      if (previous?.key === key) {
        return { key, direction: previous.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  const periodLabel = (value: string): string => {
    switch (value) {
      case 'daily': return t('period.daily');
      case 'weekly': return t('period.weekly');
      case 'monthly': return t('period.monthly');
      case 'session': return t('period.session');
      case 'blocks': return t('period.blocks');
      default: return value || t('reports.noPeriod');
    }
  };

  const exportOutput = async () => {
    if (!displayResult || !request) return;
    const jsonOutput = request.options.json === true;
    const content = jsonOutput
      ? displayResult.stdout
      : `${request.command}\n\n${displayResult.stdout}\n\n${displayResult.stderr}`;
    const ext = jsonOutput ? 'json' : 'txt';
    const agentLabel = request.options.agent ?? 'all-agents';
    try {
      const dialogResult = await window.electronAPI.app.chooseSavePath({
        defaultPath: `ccusage-${agentLabel}-${request.effectivePeriod}-${Date.now()}.${ext}`,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (!dialogResult.canceled && dialogResult.filePath) {
        const saved = await window.electronAPI.app.saveFile(dialogResult.filePath, content);
        if (!saved) {
          alert(t('reports.exportFailed'));
        }
      }
    } catch {
      alert(t('reports.exportFailed'));
    }
  };

  const exportCsv = async () => {
    if (!table || sortedRows.length === 0 || !request) return;
    const content = buildReportCsv(table.columns, sortedRows);
    const agentLabel = request.options.agent ?? 'all-agents';
    try {
      const dialogResult = await window.electronAPI.app.chooseSavePath({
        defaultPath: `ccusage-${agentLabel}-${request.effectivePeriod}-${Date.now()}.csv`,
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      });
      if (!dialogResult.canceled && dialogResult.filePath) {
        const saved = await window.electronAPI.app.saveFile(dialogResult.filePath, content);
        if (!saved) {
          alert(t('reports.csvExportFailed'));
        }
      }
    } catch {
      alert(t('reports.csvExportFailed'));
    }
  };

  const chartSupportsPeriod =
    effectivePeriod === 'daily' ||
    effectivePeriod === 'weekly' ||
    effectivePeriod === 'monthly';
  const chartGranularity: Granularity =
    effectivePeriod === 'weekly'
      ? 'weekly'
      : effectivePeriod === 'monthly'
        ? 'monthly'
        : 'daily';

  const chartEntries = useMemo(() => {
    if (!parsed || !chartSupportsPeriod) return [];
    if (effectivePeriod === 'monthly') {
      return periodEntries.map((entry) => {
        const rawDate = entry.date ?? entry.period ?? entry.month ?? '';
        if (/^\d{4}-\d{2}$/.test(rawDate)) {
          return { ...entry, date: `${rawDate}-01` };
        }
        if (entry.month && /^\d{4}-\d{2}$/.test(entry.month)) {
          return { ...entry, date: `${entry.month}-01` };
        }
        return entry;
      });
    }
    return periodEntries;
  }, [parsed, chartSupportsPeriod, effectivePeriod, periodEntries]);

  const countLabel =
    effectivePeriod === 'daily'
      ? t('reports.activeDays')
      : effectivePeriod === 'weekly'
        ? t('reports.weeks')
        : effectivePeriod === 'monthly'
          ? t('reports.months')
          : effectivePeriod === 'session'
            ? t('reports.sessions')
            : t('reports.billingBlocks');

  const missing = t('common.notAvailable');
  const formatMaybeNumber = (
    value: number | undefined,
    formatter: (value: number) => string = formatNumber
  ): string =>
    typeof value === 'number' && Number.isFinite(value) ? formatter(value) : missing;

  const jsonEnabled = request?.options.json === true;
  const showSummary =
    (activeTab === 'charts' || activeTab === 'table') &&
    jsonEnabled &&
    !!result?.success &&
    !!parsed &&
    hasReportData &&
    totals !== null;

  return (
    <>
      <div className="content-header">
        <h1>{t('reports.title')}</h1>
        <p>{t('reports.subtitle')}</p>
      </div>
      <div className="content-body">
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('reports.options')}</div>
          </div>

          <div className="form-row report-options-grid">
            <div className="form-group">
              <label className="form-label">{t('reports.agent')}</label>
              <AgentSwitcher
                options={detectedAgents}
                align="left"
                label={t('reports.agent')}
                value={agent}
                onChange={handleAgentChange}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{t('reports.period')}</label>
              <SelectDropdown
                options={capabilities ? capabilities.periods : [period]}
                value={period}
                onChange={(v) => handlePeriodChange(v as ReportPeriod)}
                label={t('reports.period')}
                formatLabel={periodLabel}
              />
            </div>
            {(capabilities?.options.since ?? true) && (
              <div className="form-group">
                <label className="form-label">{t('reports.since')}</label>
                <DatePicker
                  value={since}
                  onChange={setSince}
                  label={t('reports.since')}
                />
              </div>
            )}
            {(capabilities?.options.until ?? true) && (
              <div className="form-group">
                <label className="form-label">{t('reports.until')}</label>
                <DatePicker
                  value={until}
                  onChange={setUntil}
                  label={t('reports.until')}
                  align="right"
                />
              </div>
            )}
          </div>

          <div className="report-options-second-row">
            {capabilities?.options.project === true && (
              <div className="form-group" style={{ flex: '1 1 60%' }}>
                <label className="form-label">{t('reports.projectFilter')}</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('reports.projectPlaceholder')}
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                />
              </div>
            )}
            <div
              className="form-group json-toggle-group"
              style={{ flex: capabilities?.options.project === true ? '0 0 40%' : '1 1 auto' }}
            >
              <div className="json-toggle-row">
                <div className="json-toggle-info">
                  <h4>{t('reports.jsonToggle.title')}</h4>
                </div>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={asJson}
                    disabled={!request?.jsonSupported}
                    onChange={(e) => setAsJson(e.target.checked)}
                  />
                  <span className="toggle-slider" />
                </label>
              </div>
            </div>
          </div>

          {capabilitiesStatus === 'pending' && (
            <p className="form-help" role="status">{t('reports.capabilitiesLoading')}</p>
          )}
          {capabilitiesStatus === 'fallback' && (
            <p className="form-help">{t('reports.capabilitiesFallbackHint')}</p>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary"
              onClick={runReport}
              disabled={loading || !request}
            >
              {loading ? (
                <>
                  <span className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} />
                  {t('reports.running')}
                </>
              ) : (
                t('reports.generate')
              )}
            </button>
            <button
              className="btn btn-secondary"
              onClick={exportOutput}
              disabled={!displayResult || !request}
            >
              {t('reports.exportOutput')}
            </button>
            <button
              className="btn btn-secondary"
              onClick={exportCsv}
              disabled={!table || sortedRows.length === 0 || !request}
            >
              {t('reports.exportCsv')}
            </button>
            {lastUpdatedLabel && (
              <span className="cache-timestamp" style={{ marginLeft: 'auto' }}>
                {t('common.updated', { time: lastUpdatedLabel })}
              </span>
            )}
          </div>
        </div>

        {error && result && (
          <ReportErrorState
            message={t('reports.error.refreshFailed')}
            detail={describeReportFailure(error, t)}
            retrying={loading}
            onRetry={() => void refresh()}
          />
        )}
        {error && !result && (
          <ReportErrorState
            message={t('reports.error.title')}
            detail={describeReportFailure(error, t)}
            retrying={loading}
            onRetry={runReport}
          />
        )}

        {displayResult && (
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                {t('reports.commandResult')}
                <span style={{ marginLeft: '12px' }}>
                  {displayResult.success ? (
                    <span className="badge badge-success">{t('reports.success')}</span>
                  ) : 'failureKind' in displayResult &&
                    displayResult.failureKind === 'invalidOutput' ? (
                    <span className="badge badge-error">{t('reports.failedInvalidJson')}</span>
                  ) : 'failureKind' in displayResult &&
                    displayResult.failureKind === 'exception' ? (
                    <span className="badge badge-error">{t('reports.failedRequest')}</span>
                  ) : (
                    <span className="badge badge-error">{t('reports.failed', { code: displayResult.exitCode })}</span>
                  )}
                  <span className="badge badge-info" style={{ marginLeft: '6px' }}>
                    {displayResult.durationMs}ms
                  </span>
                </span>
              </div>
            </div>

            {result?.success &&
              (partialInputWarnings.length > 0 || missingPricing.hasMissingPricing) && (
                <div className="report-warning-stack">
                  {partialInputWarnings.length > 0 && (
                    <ReportWarningState
                      title={t('reportWarning.partialInput.title')}
                      detail={t('reportWarning.partialInput.detail')}
                      diagnostics={partialInputWarnings}
                    />
                  )}
                  {missingPricing.hasMissingPricing && (
                    <ReportWarningState
                      title={t('reportWarning.pricing.title')}
                      detail={t('reportWarning.pricing.detail')}
                      models={missingPricing.unpricedModels}
                    />
                  )}
                </div>
              )}

            <div className="tabs">
              {jsonEnabled && result?.success && (
                <button className={`tab-item ${activeTab === 'charts' ? 'active' : ''}`} onClick={() => setActiveTab('charts')}>
                  {t('reports.charts')}
                </button>
              )}
              {jsonEnabled && result?.success && (
                <button className={`tab-item ${activeTab === 'table' ? 'active' : ''}`} onClick={() => setActiveTab('table')}>
                  {t('reports.table')}
                </button>
              )}
              {jsonEnabled && result?.success && (
                <button className={`tab-item ${activeTab === 'json' ? 'active' : ''}`} onClick={() => setActiveTab('json')}>
                  {t('reports.jsonView')}
                </button>
              )}
              <button className={`tab-item ${activeTab === 'output' ? 'active' : ''}`} onClick={() => setActiveTab('output')}>
                {displayResult.stderr ? t('reports.outputErrors') : t('reports.output')}
              </button>
              <button className={`tab-item ${activeTab === 'raw-command' ? 'active' : ''}`} onClick={() => setActiveTab('raw-command')}>
                {t('reports.rawCommand')}
              </button>
            </div>

            {showSummary && totals && (
              <div className="stats-grid" style={{ marginBottom: '16px' }}>
                <div className="stat-card" title={t('reports.estimatedCostHint')}>
                  <div className="stat-label">{t('reports.estimatedCost')}</div>
                  <div className="stat-value">{formatMaybeNumber(totals.totalCost, formatCost)}</div>
                  {missingPricing.hasMissingPricing && (
                    <div className="stat-change report-cost-warning">
                      {t('reportWarning.pricing.title')}
                    </div>
                  )}
                </div>
                <div className="stat-card">
                  <div className="stat-label">{t('reports.totalTokens')}</div>
                  <div className="stat-value">{formatMaybeNumber(totals.totalTokens)}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">{t('reports.inputOutput')}</div>
                  <div className="stat-value" style={{ fontSize: '16px' }}>
                    {formatMaybeNumber(totals.inputTokens)} / {formatMaybeNumber(totals.outputTokens)}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">
                    {countLabel} / {t('reports.models')}
                  </div>
                  <div className="stat-value" style={{ fontSize: '16px' }}>
                    {reportRowCount} / {modelCount}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'charts' && (
              !jsonEnabled || !result?.success ? (
                <div className="empty-state">
                  <EmptyChartIcon />
                  <h3>{t('reports.noChart.title')}</h3>
                  <p>{t('reports.noChart.body')}</p>
                </div>
              ) : !chartSupportsPeriod ? (
                parsed && hasReportData ? (
                  <div className="empty-state">
                    <EmptyChartIcon />
                    <h3>{t('reports.chartsUnavailable.title')}</h3>
                    <p>{t('reports.chartsUnavailable.body')}</p>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: '12px' }}
                      onClick={() => setActiveTab('table')}
                    >
                      {t('reports.openTable')}
                    </button>
                  </div>
                ) : (
                  <div className="empty-state">
                    <EmptyChartIcon />
                    <h3>{t('reports.noChart.title')}</h3>
                    <p>{t('reports.noChart.body')}</p>
                  </div>
                )
              ) : chartEntries.length === 0 ? (
                <div className="empty-state">
                  <EmptyChartIcon />
                  <h3>{t('reports.noChart.title')}</h3>
                  <p>{t('reports.noChart.body')}</p>
                </div>
              ) : (
                <div>
                  <div className="chart-view-tabs">
                    {(['bar', 'line'] as const).map((v) => (
                      <button
                        key={v}
                        className={`chart-view-tab ${chartView === v ? 'active' : ''}`}
                        onClick={() => setChartView(v)}
                      >
                        {v === 'bar' && t('reports.stackedBar')}
                        {v === 'line' && t('reports.trend')}
                      </button>
                    ))}
                  </div>

                  {chartView === 'bar' && (
                    <div style={{ marginTop: '16px' }}>
                      <BarChart
                        entries={chartEntries}
                        height={360}
                        granularity={chartGranularity}
                        title={t('chart.tokenUsageByModel', {
                          granularity: periodLabel(effectivePeriod),
                        })}
                      />
                    </div>
                  )}
                  {chartView === 'line' && (
                    <div style={{ marginTop: '16px' }}>
                      <LineChart
                        entries={chartEntries}
                        height={320}
                        granularity={chartGranularity}
                        metric="both"
                      />
                    </div>
                  )}
                </div>
              )
            )}

            {activeTab === 'table' && (
              !jsonEnabled || !result?.success ? (
                <div className="empty-state">
                  <EmptyChartIcon />
                  <h3>{t('reports.tableEmpty.title')}</h3>
                  <p>{t('reports.tableEmpty.body')}</p>
                </div>
              ) : !parsed || !hasReportData || !table || table.columns.length === 0 ? (
                <div className="empty-state">
                  <EmptyChartIcon />
                  <h3>{t('reports.tableEmpty.title')}</h3>
                  <p>{t('reports.tableEmpty.body')}</p>
                </div>
              ) : (
                <div className="report-table-section">
                  <div className="report-table-toolbar">
                    <span className="report-table-meta">
                      {t('reports.rowsCount', { count: sortedRows.length })} · {t('reports.csvSortHint')}
                    </span>
                  </div>
                  <div className="report-table-wrap">
                    <table className="report-table">
                      <thead>
                        <tr>
                          {table.columns.map((column) => {
                            const sorted = activeSort?.key === column.key;
                            const ariaSort = sorted
                              ? activeSort?.direction === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : 'none';
                            const sortTitle = sorted
                              ? `${t('reports.sortBy', { column: column.label })} · ${
                                  activeSort?.direction === 'asc'
                                    ? t('reports.sortAscending')
                                    : t('reports.sortDescending')
                                }`
                              : t('reports.sortBy', { column: column.label });
                            return (
                              <th
                                key={column.key}
                                scope="col"
                                aria-sort={ariaSort}
                                className={
                                  column.align === 'right'
                                    ? 'report-table-cell-right'
                                    : 'report-table-cell-left'
                                }
                              >
                                <button
                                  type="button"
                                  className="report-table-sort"
                                  onClick={() => handleSort(column.key)}
                                  title={sortTitle}
                                >
                                  <span>{column.label}</span>
                                  <span
                                    className={`report-table-sort-indicator ${sorted ? 'active' : ''}`}
                                    aria-hidden="true"
                                  >
                                    {sorted ? (activeSort?.direction === 'asc' ? '▲' : '▼') : '↕'}
                                  </span>
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedRows.map((row) => (
                          <tr key={`${row.kind}-${row.index}`}>
                            {table.columns.map((column) => (
                              <td
                                key={column.key}
                                className={
                                  column.align === 'right'
                                    ? 'report-table-cell-right numeric'
                                    : 'report-table-cell-left'
                                }
                              >
                                {column.format(column.raw(row))}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            )}

            {activeTab === 'json' && jsonEnabled && result?.success && (
              <pre className="terminal-output">
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(result.stdout), null, 2);
                  } catch {
                    return result.stdout;
                  }
                })()}
              </pre>
            )}

            {activeTab === 'output' && (
              <div>
                <pre className={`terminal-output ${!displayResult.success ? 'error' : ''}`}>
                  {displayResult.stdout + (displayResult.stderr ? `\n\n${t('reports.stderr')}\n${displayResult.stderr}` : '') || t('common.noOutput')}
                </pre>
              </div>
            )}

            {activeTab === 'raw-command' && (
              <div>
                <div className="form-help" style={{ marginBottom: '8px' }}>
                  {t('reports.copyPrompt')}
                </div>
                <pre className="terminal-output">{request?.command ?? ''}</pre>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '10px' }}
                  disabled={!request}
                  onClick={async () => {
                    if (!request) return;
                    const ok = await copyToClipboard(request.command);
                    if (!ok) alert(t('reports.copyFailed'));
                  }}
                >
                  {t('reports.copyCommand')}
                </button>
              </div>
            )}
          </div>
        )}

        {!displayResult && loading && (
          <div className="card">
            <div className="empty-state" role="status">
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
                <div className="spinner" />
              </div>
              <h3>{t('reports.loadingReport')}</h3>
              <p>{t('reports.loadingReportHint')}</p>
            </div>
          </div>
        )}

        {!displayResult && !loading && (
          <div className="card">
            <div className="empty-state">
              <EmptyChartIcon />
              <h3>{t('reports.noReport.title')}</h3>
              <p>{t('reports.noReport.body')}</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
