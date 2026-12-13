import { useEffect, useState } from 'react';

export default function About() {
  const [cliVersion, setCliVersion] = useState('');
  const [appVersion, setAppVersion] = useState('');
  const [systemInfo, setSystemInfo] = useState<{ platform?: string; arch?: string }>({});

  useEffect(() => {
    window.electronAPI.cli.getVersion().then(setCliVersion).catch(() => {});
    window.electronAPI.app.getSystemInfo().then((i) => {
      setAppVersion(i.appVersion);
      setSystemInfo({ platform: i.platform, arch: i.arch });
    }).catch(() => {});
  }, []);

  const links = [
    { label: 'Documentation', url: 'https://ccusage.com/guide/' },
    { label: 'GitHub Repository', url: 'https://github.com/ccusage/ccusage' },
    { label: 'Report an Issue', url: 'https://github.com/ccusage/ccusage/issues' },
    { label: 'Community Projects', url: 'https://github.com/ccusage/ccusage/discussions' },
    { label: 'Sponsor', url: 'https://github.com/sponsors/ryoppippi' }
  ];

  return (
    <>
      <div className="content-header">
        <h1>About ccusage</h1>
        <p>Analyze coding agent CLI token usage and costs from local data</p>
      </div>
      <div className="content-body">
        <div className="card" style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{
            width: '80px',
            height: '80px',
            borderRadius: '20px',
            backgroundColor: '#D97757',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 'bold',
            fontSize: '36px',
            color: 'white',
            marginBottom: '20px',
            boxShadow: 'var(--shadow-lg)'
          }}>
            C
          </div>
          <h2 style={{ fontSize: '24px', fontWeight: 700, marginBottom: '4px' }}>ccusage Desktop</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '24px' }}>
            Version {appVersion || '0.0.0'} (CLI v{cliVersion || 'unknown'})
            <br />
            {systemInfo.platform} · {systemInfo.arch}
          </p>

          <div style={{
            maxWidth: '500px',
            margin: '0 auto 32px',
            padding: '16px 20px',
            backgroundColor: 'var(--bg-secondary)',
            borderRadius: 'var(--border-radius)',
            border: '1px solid var(--border-color)',
            fontSize: '13px',
            lineHeight: 1.7,
            color: 'var(--text-secondary)',
            textAlign: 'left'
          }}>
            ccusage is a command-line tool that analyzes token usage and costs from various AI coding
            agent logs stored locally on your machine. This desktop application provides a graphical
            interface for generating reports, managing adapters, and visualizing your AI coding spend.
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px', marginBottom: '24px' }}>
            {links.map((l) => (
              <button
                key={l.url}
                className="btn btn-secondary btn-sm"
                onClick={() => window.electronAPI.app.openExternal(l.url)}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            <p>Released under the MIT License.</p>
            <p>© 2024 ccusage contributors.</p>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">Supported Agents</div>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '16px' }}>
            ccusage supports analyzing data from these AI coding agents. Click an agent to view its documentation.
          </p>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '8px'
          }}>
            {['codex', 'claude', 'opencode', 'pi', 'amp', 'codebuff', 'copilot', 'droid', 'gemini', 'goose', 'hermes', 'kilo', 'kimi', 'openclaw', 'qwen'].map((a) => (
              <button
                key={a}
                className="btn btn-outline btn-sm"
                style={{ justifyContent: 'center' }}
                onClick={() => window.electronAPI.app.openExternal(`https://ccusage.com/guide/${a}/`)}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">Third-Party & Open Source</div>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '12px' }}>
            This application uses open-source components. Key dependencies:
          </p>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: '8px'
          }}>
            {[
              ['Electron', 'Desktop framework', 'https://www.electronjs.org/'],
              ['React', 'UI library', 'https://react.dev/'],
              ['TypeScript', 'Language', 'https://www.typescriptlang.org/'],
              ['Vite', 'Build tool', 'https://vitejs.dev/'],
              ['electron-builder', 'Packaging', 'https://www.electron.build/'],
              ['electron-updater', 'Auto-updates', 'https://www.electron.build/auto-update']
            ].map(([name, desc, url]) => (
              <div key={name} style={{
                padding: '10px 12px',
                backgroundColor: 'var(--bg-secondary)',
                borderRadius: 'var(--border-radius-sm)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
                transition: 'border-color var(--transition-fast)'
              }}
                onClick={() => window.electronAPI.app.openExternal(url)}
              >
                <div style={{ fontWeight: 600, fontSize: '13px' }}>{name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
