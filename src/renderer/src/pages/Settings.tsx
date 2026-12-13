import { useEffect, useMemo, useState } from 'react';
import { AppConfig, UpdateStatus, SystemInfo } from '@shared/types';
import { AVAILABLE_AGENTS, DEFAULT_CONFIG, ALL_AGENTS } from '@shared/constants';
import SelectDropdown from '@renderer/components/SelectDropdown';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import { computeSinceDate, extractDetectedAgents, parseReportJson } from '@renderer/utils/chart-helpers';

interface SettingsProps {
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
}

type TabKey = 'general' | 'appearance' | 'updates' | 'advanced';

export default function Settings({ config, onConfigChange }: SettingsProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('general');
  const [localConfig, setLocalConfig] = useState<AppConfig>(config);
  const [hasChanges, setHasChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [cliPath, setCliPath] = useState('');
  const [cliVersion, setCliVersion] = useState('');

  // --- Agent discovery: fetch all-agent data to populate the Default Agent dropdown ---
  const agentDiscoverySince = useMemo(() => computeSinceDate('monthly'), []);

  const agentDiscoveryOptions = useMemo(
    () => ({ period: 'daily' as const, json: true, since: agentDiscoverySince }),
    [agentDiscoverySince]
  );

  const { result: agentDiscoveryResult } = useCachedReport(agentDiscoveryOptions);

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
    setLocalConfig(config);
    setHasChanges(false);
  }, [config]);

  useEffect(() => {
    window.electronAPI.update.getStatus().then(setUpdateStatus).catch(() => {});
    window.electronAPI.app.getSystemInfo().then(setSystemInfo).catch(() => {});
    window.electronAPI.cli.getBinaryPath().then(setCliPath).catch(() => {});
    window.electronAPI.cli.getVersion().then(setCliVersion).catch(() => {});

    const offUpdate = window.electronAPI.update.onStatus(setUpdateStatus);
    return () => { offUpdate?.(); };
  }, []);

  const updateConfig = (updates: Partial<AppConfig>) => {
    setLocalConfig((prev) => ({ ...prev, ...updates }));
    setHasChanges(true);
  };

  const saveConfig = async () => {
    setSaving(true);
    try {
      const saved = await window.electronAPI.app.setConfig(localConfig);
      onConfigChange(saved);
      setHasChanges(false);
    } finally {
      setSaving(false);
    }
  };

  const resetConfig = () => {
    setLocalConfig(config);
    setHasChanges(false);
  };

  const chooseBinaryPath = async () => {
    // In the Electron renderer `process.platform` is not available
    // (contextIsolation + sandbox). Use the platform reported by the main
    // process via `systemInfo` when possible, falling back to a safe
    // wildcard filter for unknown environments (e.g. browser preview).
    const isWin = systemInfo?.platform === 'win32';
    const result = await window.electronAPI.app.choosePath({
      properties: ['openFile'],
      filters: [{ name: 'Executable', extensions: isWin ? ['exe'] : ['*'] }]
    });
    if (!result.canceled && result.filePaths[0]) {
      updateConfig({ customBinaryPath: result.filePaths[0] });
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
    { key: 'general', label: 'General' },
    { key: 'appearance', label: 'Appearance' },
    { key: 'updates', label: 'Updates' },
    { key: 'advanced', label: 'Advanced' }
  ];

  return (
    <>
      <div className="content-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1>Settings</h1>
            <p>Configure ccusage desktop application behavior</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-outline" onClick={resetConfig} disabled={!hasChanges || saving}>
              Reset
            </button>
            <button className="btn btn-primary" onClick={saveConfig} disabled={!hasChanges || saving}>
              {saving ? (
                <>
                  <span className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} />
                  Saving...
                </>
              ) : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
      <div className="content-body">
        <div className="tabs" style={{ marginTop: 0 }}>
          {tabs.map((t) => (
            <button
              key={t.key}
              className={`tab-item ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'general' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>General Settings</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Launch on Startup</h4>
                <p>Automatically open ccusage when you log in to your computer</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={localConfig.launchOnStartup}
                  onChange={(e) => updateConfig({ launchOnStartup: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Close to Tray</h4>
                <p>Keep running in the background when window is closed</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={localConfig.closeToTray}
                  onChange={(e) => updateConfig({ closeToTray: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Default Agent</h4>
                <p>Agent used for quick reports and dashboard overview</p>
              </div>
              <SelectDropdown
                options={detectedAgents}
                value={localConfig.defaultAgent || DEFAULT_CONFIG.defaultAgent}
                onChange={(v) => updateConfig({ defaultAgent: v })}
                align="right"
              />
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Language</h4>
                <p>Application display language</p>
              </div>
              <SelectDropdown
                options={['en', 'zh-CN', 'ja']}
                value={localConfig.language}
                onChange={(v) => updateConfig({ language: v })}
                align="right"
              />
            </div>
          </div>
        )}

        {activeTab === 'appearance' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>Appearance</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Theme</h4>
                <p>Choose between light, dark, or system theme</p>
              </div>
              <SelectDropdown
                options={['system', 'dark', 'light']}
                value={localConfig.theme}
                onChange={(v) => updateConfig({ theme: v as AppConfig['theme'] })}
                align="right"
              />
            </div>

            <div className="setting-row" style={{ borderBottom: 'none' }}>
              <div className="setting-info">
                <h4>Preview</h4>
                <p>Current theme preview with UI sample</p>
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
              <button className="btn btn-primary btn-sm">Primary</button>
              <button className="btn btn-secondary btn-sm">Secondary</button>
              <button className="btn btn-outline btn-sm">Outline</button>
              <span className="badge badge-success">Success</span>
              <span className="badge badge-error">Error</span>
              <span className="badge badge-info">Info</span>
            </div>
          </div>
        )}

        {activeTab === 'updates' && (
          <div className="card">
            <div className="card-title" style={{ marginBottom: '16px' }}>Updates</div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Auto Check for Updates</h4>
                <p>Automatically check for new versions on app launch</p>
              </div>
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={localConfig.autoCheckUpdates}
                  onChange={(e) => updateConfig({ autoCheckUpdates: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <h4>Application Version</h4>
                <p>
                  Installed: v{systemInfo?.appVersion || '0.0.0'}
                  {updateStatus?.latestVersion && updateStatus.latestVersion !== systemInfo?.appVersion && (
                    <> · Latest: v{updateStatus.latestVersion}</>
                  )}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {updateStatus?.available && !updateStatus.downloading && !updateStatus.downloaded && (
                  <button className="btn btn-primary btn-sm" onClick={downloadUpdate}>
                    Download Update
                  </button>
                )}
                {updateStatus?.downloading && (
                  <span className="badge badge-info" style={{ height: '32px', padding: '0 12px', alignItems: 'center', display: 'inline-flex' }}>
                    Downloading {Math.round(updateStatus.downloadProgress)}%
                  </span>
                )}
                {updateStatus?.downloaded && (
                  <button className="btn btn-primary btn-sm" onClick={installUpdate}>
                    Install & Restart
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
                      Checking...
                    </>
                  ) : 'Check Now'}
                </button>
              </div>
            </div>

            <div className="setting-row" style={{ borderBottom: 'none' }}>
              <div className="setting-info">
                <h4>CLI Version</h4>
                <p>
                  Installed: {updateStatus?.cliVersion || cliVersion || 'unknown'}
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
              <div className="card-title" style={{ marginBottom: '16px' }}>CLI Binary</div>

              <div className="form-group">
                <label className="form-label">Custom Binary Path (optional)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Path to ccusage native binary"
                    value={localConfig.customBinaryPath || ''}
                    onChange={(e) => updateConfig({ customBinaryPath: e.target.value })}
                  />
                  <button className="btn btn-secondary" onClick={chooseBinaryPath}>
                    Browse
                  </button>
                </div>
                <div className="form-help">
                  Leave empty to use the bundled binary. Current resolved path:
                  <code style={{ display: 'block', marginTop: '4px', padding: '4px 8px', backgroundColor: 'var(--bg-tertiary)', borderRadius: '4px' }}>
                    {cliPath || '(not found)'}
                  </code>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-title" style={{ marginBottom: '16px' }}>System Information</div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {[
                  ['Platform', systemInfo?.platform || '—'],
                  ['Architecture', systemInfo?.arch || '—'],
                  ['OS Version', systemInfo?.version || '—'],
                  ['Electron', systemInfo?.electronVersion || '—'],
                  ['Node.js', systemInfo?.nodeVersion || '—'],
                  ['App Version', systemInfo?.appVersion || '—'],
                  ['Home Dir', systemInfo?.homeDir || '—'],
                  ['App Data', systemInfo?.appDataDir || '—']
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
                  Show Config File
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => systemInfo && window.electronAPI.app.openPath(systemInfo.appDataDir)}
                >
                  Open App Data
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
