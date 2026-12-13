import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AppConfig, ReportOptions } from '@shared/types';
import { AVAILABLE_AGENTS, REPORT_PERIODS, ALL_AGENTS } from '@shared/constants';
import { parseReportJson, formatCost, formatNumber, extractDetectedAgents, computeSinceDate } from '@renderer/utils/chart-helpers';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import BarChart from '@renderer/components/charts/BarChart';
import LineChart from '@renderer/components/charts/LineChart';
import SelectDropdown from '@renderer/components/SelectDropdown';
import DatePicker from '@renderer/components/DatePicker';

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

type TabKey = 'output' | 'json' | 'raw-command' | 'charts';

export default function Reports(_props: ReportsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [agent, setAgent] = useState(searchParams.get('agent') || ALL_AGENTS);
  const [period, setPeriod] = useState<ReportOptions['period']>(
    (searchParams.get('period') as ReportOptions['period']) || 'daily'
  );
  const [since, setSince] = useState(searchParams.get('since') || '');
  const [until, setUntil] = useState(searchParams.get('until') || '');
  const [project, setProject] = useState(searchParams.get('project') || '');
  const [asJson, setAsJson] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('charts');
  const [chartView, setChartView] = useState<'bar' | 'line'>('bar');

  const reportOptions = useMemo<ReportOptions>(
    () => ({
      agent: agent === ALL_AGENTS ? undefined : agent,
      period,
      since: since || undefined,
      until: until || undefined,
      project: project || undefined,
      json: asJson,
    }),
    [agent, period, since, until, project, asJson]
  );

  // Reports page never auto-fetches: data is only read when the user clicks
  // "Generate Report" (which calls refresh). Cached entries are reused
  // instantly when the same options are revisited.
  const { result, loading, lastUpdatedLabel, refresh } = useCachedReport(reportOptions, false);

  // --- Agent discovery: fetch all-agent data to populate the Agent dropdown ---
  const agentDiscoverySince = useMemo(() => {
    const d = computeSinceDate('monthly');
    return d;
  }, []);

  const agentDiscoveryOptions = useMemo(
    () => ({ period: 'daily' as const, json: true, since: agentDiscoverySince }),
    [agentDiscoverySince]
  );

  const { result: agentDiscoveryResult } = useCachedReport(agentDiscoveryOptions, false);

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
    const params: Record<string, string> = { agent, period: period ?? 'daily' };
    if (since) params.since = since;
    if (until) params.until = until;
    if (project) params.project = project;
    setSearchParams(params);
  }, [agent, period, since, until, project, setSearchParams]);

  const runReport = useCallback(() => {
    updateUrlParams();
    refresh();
    setActiveTab(asJson ? 'charts' : 'output');
  }, [updateUrlParams, refresh, asJson]);

  const parsed = useMemo(() => {
    if (!result?.success || !result.stdout) return null;
    return parseReportJson(result.stdout);
  }, [result]);

  const getCommand = (): string => {
    const parts = ['ccusage'];
    if (agent && agent !== ALL_AGENTS) parts.push(agent);
    if (period) parts.push(period);
    if (since) parts.push('--since', since);
    if (until) parts.push('--until', until);
    if (project) parts.push('--project', project);
    if (asJson) parts.push('--json');
    return parts.join(' ');
  };

  const exportOutput = async () => {
    if (!result) return;
    const content = asJson ? result.stdout : `${getCommand()}\n\n${result.stdout}\n\n${result.stderr}`;
    const ext = asJson ? 'json' : 'txt';
    const agentLabel = agent === ALL_AGENTS ? 'all-agents' : agent;
    const dialogResult = await window.electronAPI.app.chooseSavePath({
      defaultPath: `ccusage-${agentLabel}-${period}-${Date.now()}.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });
    if (!dialogResult.canceled && dialogResult.filePath) {
      const saved = await window.electronAPI.app.saveFile(dialogResult.filePath, content);
      if (!saved) {
        alert('Export failed. You can copy the output manually.');
      }
    }
  };

  const hasChartData = !!parsed && parsed.allEntries.length > 0;
  const totals = parsed?.totals;

  return (
    <>
      <div className="content-header">
        <h1>Reports</h1>
        <p>Generate detailed usage and cost reports for AI coding agents</p>
      </div>
      <div className="content-body">
        <div className="card">
          <div className="card-header">
            <div className="card-title">Report Options</div>
          </div>

          <div className="form-row report-options-grid">
            <div className="form-group">
              <label className="form-label">Agent</label>
              <SelectDropdown
                options={detectedAgents}
                value={agent}
                onChange={setAgent}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Period</label>
              <SelectDropdown
                options={['', ...REPORT_PERIODS.map((p) => p.value)]}
                value={period || ''}
                onChange={(v) => setPeriod(v as ReportOptions['period'])}
                placeholder="(None)"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Since</label>
              <DatePicker
                value={since}
                onChange={setSince}
                placeholder="YYYY-MM-DD"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Until</label>
              <DatePicker
                value={until}
                onChange={setUntil}
                placeholder="YYYY-MM-DD"
              />
            </div>
          </div>

          <div className="report-options-second-row">
            <div className="form-group" style={{ flex: '0 0 60%' }}>
              <label className="form-label">Project Filter</label>
              <input
                type="text"
                className="form-input"
                placeholder="project name (optional)"
                value={project}
                onChange={(e) => setProject(e.target.value)}
              />
            </div>
            <div className="form-group json-toggle-group" style={{ flex: '0 0 40%' }}>
              <div className="json-toggle-row">
                <div className="json-toggle-info">
                  <h4>Output as JSON</h4>
                  <p>Machine-readable JSON format for programmatic use</p>
                </div>
                <label className="toggle-switch">
                  <input type="checkbox" checked={asJson} onChange={(e) => setAsJson(e.target.checked)} />
                  <span className="toggle-slider" />
                </label>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '8px', alignItems: 'center' }}>
            <button className="btn btn-primary" onClick={runReport} disabled={loading}>
              {loading ? (
                <>
                  <span className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} />
                  Running...
                </>
              ) : (
                'Generate Report'
              )}
            </button>
            <button className="btn btn-secondary" onClick={exportOutput} disabled={!result}>
              Export Output
            </button>
            {lastUpdatedLabel && (
              <span className="cache-timestamp" style={{ marginLeft: 'auto' }}>
                Updated {lastUpdatedLabel}
              </span>
            )}
          </div>
        </div>

        {result && (
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                Command Result
                <span style={{ marginLeft: '12px' }}>
                  {result.success ? (
                    <span className="badge badge-success">Success</span>
                  ) : (
                    <span className="badge badge-error">Failed (exit {result.exitCode})</span>
                  )}
                  <span className="badge badge-info" style={{ marginLeft: '6px' }}>
                    {result.durationMs}ms
                  </span>
                </span>
              </div>
            </div>

            <div className="tabs">
              {asJson && result.success && (
                <button className={`tab-item ${activeTab === 'charts' ? 'active' : ''}`} onClick={() => setActiveTab('charts')}>
                  Charts
                </button>
              )}
              {asJson && result.success && (
                <button className={`tab-item ${activeTab === 'json' ? 'active' : ''}`} onClick={() => setActiveTab('json')}>
                  JSON View
                </button>
              )}
              <button className={`tab-item ${activeTab === 'output' ? 'active' : ''}`} onClick={() => setActiveTab('output')}>
                {result.stderr ? 'Output & Errors' : 'Output'}
              </button>
              <button className={`tab-item ${activeTab === 'raw-command' ? 'active' : ''}`} onClick={() => setActiveTab('raw-command')}>
                Raw Command
              </button>
            </div>

            {activeTab === 'charts' && asJson && result.success && hasChartData && (
              <div>
                {totals && (
                  <div className="stats-grid" style={{ marginBottom: '16px' }}>
                    <div className="stat-card">
                      <div className="stat-label">Total Cost</div>
                      <div className="stat-value">{formatCost(totals.totalCost ?? 0)}</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Total Tokens</div>
                      <div className="stat-value">{formatNumber(totals.totalTokens ?? 0)}</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Input / Output</div>
                      <div className="stat-value" style={{ fontSize: '16px' }}>
                        {formatNumber(totals.inputTokens ?? 0)} / {formatNumber(totals.outputTokens ?? 0)}
                      </div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Sessions / Models</div>
                      <div className="stat-value" style={{ fontSize: '16px' }}>
                        {parsed!.allEntries.length} / {parsed!.byModel.size}
                      </div>
                    </div>
                  </div>
                )}

                <div className="chart-view-tabs">
                  {(['bar', 'line'] as const).map((v) => (
                    <button
                      key={v}
                      className={`chart-view-tab ${chartView === v ? 'active' : ''}`}
                      onClick={() => setChartView(v)}
                    >
                      {v === 'bar' && 'Stacked Bar'}
                      {v === 'line' && 'Trend'}
                    </button>
                  ))}
                </div>

                {chartView === 'bar' && (
                  <div style={{ marginTop: '16px' }}>
                    <BarChart entries={parsed!.allEntries} height={360} />
                  </div>
                )}
                {chartView === 'line' && (
                  <div style={{ marginTop: '16px' }}>
                    <LineChart entries={parsed!.allEntries} height={320} />
                  </div>
                )}
              </div>
            )}

            {activeTab === 'charts' && (!asJson || !result.success || !hasChartData) && (
              <div className="empty-state">
                <div className="empty-state-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 3v18h18" />
                    <path d="M7 14l3-4 3 3 5-7" />
                  </svg>
                </div>
                <h3>No chart data available</h3>
                <p>Enable JSON output and generate a report with data to see charts here.</p>
              </div>
            )}

            {activeTab === 'json' && asJson && result.success && (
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
                <pre className={`terminal-output ${!result.success ? 'error' : ''}`}>
                  {result.stdout + (result.stderr ? `\n\n--- STDERR ---\n${result.stderr}` : '') || '(no output)'}
                </pre>
              </div>
            )}

            {activeTab === 'raw-command' && (
              <div>
                <div className="form-help" style={{ marginBottom: '8px' }}>
                  Copy and paste this into your terminal to run the same report:
                </div>
                <pre className="terminal-output">{getCommand()}</pre>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '10px' }}
                  onClick={async () => {
                    const ok = await copyToClipboard(getCommand());
                    if (!ok) alert('Could not copy command.');
                  }}
                >
                  Copy Command
                </button>
              </div>
            )}
          </div>
        )}

        {!result && !loading && (
          <div className="card">
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>No report generated yet</h3>
              <p>Click "Generate Report" above to fetch usage data. Cached results will appear instantly here on future visits.</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
