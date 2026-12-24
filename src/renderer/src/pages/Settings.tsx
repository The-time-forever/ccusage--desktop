import { useEffect, useMemo, useRef, useState } from 'react';
import { AppConfig, UpdateStatus, SystemInfo } from '@shared/types';
import { AVAILABLE_AGENTS, DEFAULT_CONFIG, ALL_AGENTS } from '@shared/constants';
import { LANGUAGE_OPTIONS, getLanguageLabel } from '@shared/i18n';
import AgentSwitcher from '@renderer/components/AgentSwitcher';
import SelectDropdown from '@renderer/components/SelectDropdown';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import { clearSupportedAgentsCache } from '@renderer/hooks/use-supported-agents';
import { isJsonReportResult } from '@renderer/utils/report-validation';
import { computeSinceDate, extractDetectedAgents, parseReportJson } from '@renderer/utils/chart-helpers';
import { clearAll } from '@renderer/utils/report-cache';
import { clearReportCapabilityCache } from '@renderer/utils/report-capabilities';
import { useI18n } from '@renderer/i18n';

interface SettingsProps {
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
}

type TabKey = 'general' | 'appearance' | 'updates' | 'advanced';

export default function Settings({ config, onConfigChange }: SettingsProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<TabKey>('general');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [cliPath, setCliPath] = useState('');
  const [cliVersion, setCliVersion] = useState('');
  const [binaryPathDraft, setBinaryPathDraft] = useState(config.customBinaryPath ?? '');
  const applySeq = useRef(0);

  // --- Agent discovery: fetch all-agent data to populate the Default Agent dropdown ---
  const agentDiscoverySince = useMemo(() => computeSinceDate('monthly'), []);

  const agentDiscoveryOptions = useMemo(
    () => ({ period: 'daily' as const, json: true, since: agentDiscoverySince }),
    [agentDiscoverySince]
  );

  const { result: agentDiscoveryResult } = useCachedReport(
    agentDiscoveryOptions,
    true,
    isJsonReportResult
  );

  const detectedAgents = useMemo(() => {
    const agentList = (!agentDiscoveryResult?.success || !agentDiscoveryResult.stdout)
      ? [...AVAILABLE_AGENTS]
      : (() => {
          const parsed = parseReportJson(agentDiscoveryResult.stdout);
          if (!parsed) return [...AVAILABLE_AGENTS];
          const agents = extractDetectedAgents(parsed.allEntries);
          return agents.length > 0 ? agents : [...AVAILABLE_AGENTS];
        })();
    return [ALL_AGENTS, ...agentList] as readonly string[];
  }, [agentDiscoveryResult]);

  useEffect(() => {
    setBinaryPathDraft(config.customBinaryPath ?? '');
  }, [config.customBinaryPath]);

  useEffect(() => {
    window.electronAPI.update.getStatus().then(setUpdateStatus).catch(() => {});
    window.electronAPI.app.getSystemInfo().then(setSystemInfo).catch(() => {});
    window.electronAPI.cli.getBinaryPath().then(setCliPath).catch(() => {});
    window.electronAPI.cli.getVersion().then(setCliVersion).catch(() => {});

    const offUpdate = window.electronAPI.update.onStatus(setUpdateStatus);
    return () => { offUpdate?.(); };
  }, []);

  // Settings apply immediately. The sequence guard keeps a slower earlier
  // response from overwriting the newest configuration in the UI.
  const applyConfig = (updates: Partial<AppConfig>) => {
    const seq = ++applySeq.current;
    window.electronAPI.app.setConfig(updates)
      .then((saved) => {
        if (updates.customBinaryPath !== undefined) {
          // A saved binary override (including reset/clear) changes which
          // kernel produced reports; drop renderer cache entries built by the
          // previous binary so pages refetch with the new one.
          clearAll();
          clearReportCapabilityCache();
          clearSupportedAgentsCache();
        }
        if (seq === applySeq.current) onConfigChange(saved);
      })
      .catch((err) => {
        console.error('Failed to update config:', err);
      });
  };

  const resetConfig = () => {
    setBinaryPathDraft('');
    applyConfig({ ...DEFAULT_CONFIG, customBinaryPath: '' });
  };

  const commitBinaryPath = () => {
    const next = binaryPathDraft.trim();
    if (next !== (config.customBinaryPath ?? '')) {
      applyConfig({ customBinaryPath: next });
    }
  };

  const chooseBinaryPath = async () => {
    // In the Electron renderer `process.platform` is not available
    // (contextIsolation + sandbox). Use the platform reported by the main
    // process via `systemInfo` when possible, falling back to a safe
    // wildcard filter for unknown environments (e.g. browser preview).
    const isWin = systemInfo?.platform === 'win32';
    const result = await window.electronAPI.app.choosePath({
      properties: ['openFile'],
      filters: [{ name: t('settings.advanced.executable'), extensions: isWin ? ['exe'] : ['*'] }]
    });
    if (!result.canceled && result.filePaths[0]) {
      const selected = result.filePaths[0];
      setBinaryPathDraft(selected);
      applyConfig({ customBinaryPath: selected });
    }
  };

  const checkForUpdates = () => {
    window.electronAPI.update.check(true);
  };

  const downloadUpdate = () => {
    window.electronAPI.update.download();
  };

  const installUpdate = () => {
    window.electronAPI.update.install();
  };

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'general', label: t('settings.tab.general') },
    { key: 'appearance', label: t('settings.tab.appearance') },
    { key: 'updates', label: t('settings.tab.updates') },
    { key: 'advanced', label: t('settings.tab.advanced') }
  ];

  return (
    <>
      <div className="content-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1>{t('settings.title')}</h1>
            <p>{t('settings.subtitle')}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-outline" onClick={resetConfig}>
              {t('settings.reset')}
            </button>
          </div>
        </div>
      </div>
      <div className="content-body">
        <div className="tabs" style={{ marginTop: 0 }}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              className={`tab-item ${activeTab === tab.key ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'general' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>{t('settings.general.title')}</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.launchOnStartup.title')}</h4>
                <p>{t('settings.launchOnStartup.body')}</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={config.launchOnStartup}
                  onChange={(e) => applyConfig({ launchOnStartup: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.closeToTray.title')}</h4>
                <p>{t('settings.closeToTray.body')}</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={config.closeToTray}
                  onChange={(e) => applyConfig({ closeToTray: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.defaultAgent.title')}</h4>
                <p>{t('settings.defaultAgent.body')}</p>
              </div>
              <AgentSwitcher
                options={detectedAgents}
                label={t('settings.defaultAgent.title')}
                value={config.defaultAgent || DEFAULT_CONFIG.defaultAgent}
                onChange={(v) => applyConfig({ defaultAgent: v })}
                align="right"
              />
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.language.title')}</h4>
                <p>{t('settings.language.body')}</p>
              </div>
              <SelectDropdown
                label={t('settings.language.title')}
                options={LANGUAGE_OPTIONS.map((option) => option.value)}
                value={config.language}
                onChange={(v) => applyConfig({ language: v as AppConfig['language'] })}
                align="right"
                formatLabel={(value) => getLanguageLabel(value as AppConfig['language'])}
              />
            </div>
          </div>
        )}

        {activeTab === 'appearance' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>{t('settings.appearance.title')}</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.theme.title')}</h4>
                <p>{t('settings.theme.body')}</p>
              </div>
              <SelectDropdown
                label={t('settings.theme.title')}
                themeIcons
                options={['system', 'dark', 'light']}
                value={config.theme}
                onChange={(v) => applyConfig({ theme: v as AppConfig['theme'] })}
                align="right"
                formatLabel={(value) => {
                  switch (value) {
                    case 'system': return t('settings.theme.system');
                    case 'dark': return t('settings.theme.dark');
                    case 'light': return t('settings.theme.light');
                    default: return value;
                  }
                }}
              />
            </div>

            <div className="setting-row" style={{ borderBottom: 'none' }}>
              <div className="setting-info">
                <h4>{t('settings.preview.title')}</h4>
                <p>{t('settings.preview.body')}</p>
              </div>
            </div>
            <div style={{
              display: 'flex',
              gap: '12px',
              marginTop: '12px',
              padding: '16px',
              backgroundColor: 'var(--bg-secondary)',
              borderRadius: 'var(--border-radius)',
              border: '1px solid var(--border-color)'
            }}>
              <button className="btn btn-primary btn-sm">{t('settings.preview.primary')}</button>
              <button className="btn btn-secondary btn-sm">{t('settings.preview.secondary')}</button>
              <button className="btn btn-outline btn-sm">{t('settings.preview.outline')}</button>
              <span className="badge badge-success">{t('settings.preview.success')}</span>
              <span className="badge badge-error">{t('settings.preview.error')}</span>
              <span className="badge badge-info">{t('settings.preview.info')}</span>
            </div>
          </div>
        )}

        {activeTab === 'updates' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>{t('settings.updates.title')}</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.autoCheck.title')}</h4>
                <p>{t('settings.autoCheck.body')}</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={config.autoCheckUpdates}
                  onChange={(e) => applyConfig({ autoCheckUpdates: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>{t('settings.appVersion.title')}</h4>
                <p>
                  {t('common.installedVersion', { version: systemInfo?.appVersion || '0.0.0' })}
                  {updateStatus?.latestVersion && updateStatus.latestVersion !== systemInfo?.appVersion && (
                    <> · {t('common.latestVersion', { version: updateStatus.latestVersion })}</>
                  )}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {updateStatus?.available && !updateStatus.downloading && !updateStatus.downloaded && (
                  <button className="btn btn-primary btn-sm" onClick={downloadUpdate}>
                    {t('common.downloadUpdate')}
                  </button>
                )}
                {updateStatus?.downloading && (
                  <span className="badge badge-info" style={{ height: '32px', padding: '0 12px', alignItems: 'center', display: 'inline-flex' }}>
                    {t('common.downloading', { percent: Math.round(updateStatus.downloadProgress) })}
                  </span>
                )}
                {updateStatus?.downloaded && (
                  <button className="btn btn-primary btn-sm" onClick={installUpdate}>
                    {t('common.installRestart')}
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={checkForUpdates}
                  disabled={updateStatus?.checking || updateStatus?.downloading}
                >
                  {updateStatus?.checking ? (
                    <>
                      <span className="spinner" style={{ width: '12px', height: '12px', borderWidth: '2px' }} />
                      {t('common.checking')}
                    </>
                  ) : t('common.checkNow')}
                </button>
              </div>
            </div>

            <div className="setting-row" style={{ borderBottom: 'none' }}>
              <div className="setting-info">
                <h4>{t('settings.cliVersion.title')}</h4>
                <p>
                  {t('settings.cliVersion.installed', { version: updateStatus?.cliVersion || cliVersion || t('common.unknown') })}
                </p>
              </div>
            </div>

            {updateStatus?.error && (
              <div className="alert alert-error" style={{ marginTop: '16px' }}>
                {updateStatus.error}
              </div>
            )}

            {updateStatus?.downloading && (
              <div style={{ marginTop: '16px' }}>
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${updateStatus.downloadProgress}%` }} />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'advanced' && (
          <>
            <div className="card">
              <div className="card-title" style={{ marginBottom: '16px' }}>{t('settings.advanced.cliBinary')}</div>

              <div className="form-group">
                <label className="form-label">{t('settings.advanced.customPath')}</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={t('settings.advanced.customPathPlaceholder')}
                    value={binaryPathDraft}
                    onChange={(e) => setBinaryPathDraft(e.target.value)}
                    onBlur={commitBinaryPath}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                  <button className="btn btn-secondary" onClick={chooseBinaryPath}>
                    {t('common.browse')}
                  </button>
                </div>
                <div className="form-help">
                  {t('settings.advanced.binaryHelp')}
                  <code style={{ display: 'block', marginTop: '4px', padding: '4px 8px', backgroundColor: 'var(--bg-tertiary)', borderRadius: '4px' }}>
                    {cliPath || t('common.notFound')}
                  </code>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-title" style={{ marginBottom: '16px' }}>{t('settings.advanced.systemInfo')}</div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {[
                  [t('settings.systemInfo.platform'), systemInfo?.platform || '—'],
                  [t('settings.systemInfo.architecture'), systemInfo?.arch || '—'],
                  [t('settings.systemInfo.osVersion'), systemInfo?.version || '—'],
                  [t('settings.systemInfo.electron'), systemInfo?.electronVersion || '—'],
                  [t('settings.systemInfo.node'), systemInfo?.nodeVersion || '—'],
                  [t('settings.systemInfo.appVersion'), systemInfo?.appVersion || '—'],
                  [t('settings.systemInfo.homeDir'), systemInfo?.homeDir || '—'],
                  [t('settings.systemInfo.appData'), systemInfo?.appDataDir || '—']
                ].map(([label, value]) => (
                  <div key={label} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: 'var(--border-radius-sm)',
                    fontSize: '13px'
                  }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
                    <code style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', wordBreak: 'break-all', maxWidth: '60%', textAlign: 'right' }}>
                      {value}
                    </code>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => window.electronAPI.app.showItemInFolder('config')}
                >
                  {t('settings.advanced.showConfig')}
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => systemInfo && window.electronAPI.app.openPath(systemInfo.appDataDir)}
                >
                  {t('settings.advanced.openAppData')}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
