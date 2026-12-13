import { useEffect, useState } from 'react';
import { AVAILABLE_AGENTS } from '@shared/constants';
import { CliExecutionResult } from '@shared/types';

const AGENT_INFO: Record<string, { description: string; docs: string }> = {
  codex: { description: 'OpenAI Codex coding sessions', docs: 'https://ccusage.com/guide/codex/' },
  claude: { description: 'Anthropic Claude Code sessions', docs: 'https://ccusage.com/guide/claude/' },
  opencode: { description: 'OpenCode sessions', docs: 'https://ccusage.com/guide/opencode/' },
  pi: { description: 'Cursor Pi sessions', docs: 'https://ccusage.com/guide/pi/' },
  amp: { description: 'AMP sessions', docs: 'https://ccusage.com/guide/amp/' },
  codebuff: { description: 'CodeBuff sessions', docs: 'https://ccusage.com/guide/codebuff/' },
  copilot: { description: 'GitHub Copilot sessions', docs: 'https://ccusage.com/guide/copilot/' },
  droid: { description: 'Droid sessions', docs: 'https://ccusage.com/guide/droid/' },
  gemini: { description: 'Google Gemini sessions', docs: 'https://ccusage.com/guide/gemini/' },
  goose: { description: 'Goose sessions', docs: 'https://ccusage.com/guide/goose/' },
  hermes: { description: 'Hermes sessions', docs: 'https://ccusage.com/guide/hermes/' },
  kilo: { description: 'Kilo sessions', docs: 'https://ccusage.com/guide/kilo/' },
  kimi: { description: 'Kimi sessions', docs: 'https://ccusage.com/guide/kimi/' },
  openclaw: { description: 'OpenClaw sessions', docs: 'https://ccusage.com/guide/openclaw/' },
  qwen: { description: 'Qwen sessions', docs: 'https://ccusage.com/guide/qwen/' }
};

export default function Agents() {
  const [selectedAgent, setSelectedAgent] = useState<string>('codex');
  const [testingAgent, setTestingAgent] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, CliExecutionResult>>({});
  const [availableAgents, setAvailableAgents] = useState<string[]>(AVAILABLE_AGENTS as unknown as string[]);

  useEffect(() => {
    window.electronAPI.cli.getAvailableAgents().then((agents) => {
      if (agents?.length) setAvailableAgents(agents);
    }).catch(() => {});
  }, []);

  const testAgent = async (agent: string) => {
    setTestingAgent(agent);
    try {
      const result = await window.electronAPI.cli.execute([agent, '--help']);
      setTestResult((prev) => ({ ...prev, [agent]: result }));
    } finally {
      setTestingAgent(null);
    }
  };

  const openDocs = (agent: string) => {
    const info = AGENT_INFO[agent];
    if (info?.docs) {
      window.electronAPI.app.openExternal(info.docs);
    }
  };

  return (
    <>
      <div className="content-header">
        <h1>Agents</h1>
        <p>Manage and test AI coding agent adapters supported by ccusage</p>
      </div>
      <div className="content-body">
        <div className="card">
          <div className="card-header">
            <div className="card-title">Supported Agents</div>
            <div>
              <span className="badge badge-info">{availableAgents.length} agents available</span>
            </div>
          </div>

          <div className="agent-chips">
            {availableAgents.map((agent) => (
              <button
                key={agent}
                className={`agent-chip ${selectedAgent === agent ? 'active' : ''}`}
                onClick={() => setSelectedAgent(agent)}
              >
                {agent}
              </button>
            ))}
          </div>
        </div>

        {selectedAgent && (
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">{selectedAgent}</div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {AGENT_INFO[selectedAgent]?.description || 'Coding agent adapter'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => testAgent(selectedAgent)}
                  disabled={testingAgent === selectedAgent}
                >
                  {testingAgent === selectedAgent ? (
                    <>
                      <span className="spinner" style={{ width: '12px', height: '12px', borderWidth: '2px' }} />
                      Testing...
                    </>
                  ) : (
                    'Test Adapter'
                  )}
                </button>
                <button className="btn btn-outline btn-sm" onClick={() => openDocs(selectedAgent)}>
                  Documentation
                </button>
              </div>
            </div>

            {testResult[selectedAgent] && (
              <div style={{ marginTop: '12px' }}>
                <div style={{ marginBottom: '8px', display: 'flex', gap: '8px' }}>
                  {testResult[selectedAgent].success ? (
                    <span className="badge badge-success">Adapter is working</span>
                  ) : (
                    <span className="badge badge-error">
                      Adapter test failed (exit code {testResult[selectedAgent].exitCode})
                    </span>
                  )}
                  <span className="badge badge-info">{testResult[selectedAgent].durationMs}ms</span>
                </div>
                <pre className={`terminal-output ${!testResult[selectedAgent].success ? 'error' : ''}`} style={{ maxHeight: '300px' }}>
                  {testResult[selectedAgent].stdout || testResult[selectedAgent].stderr || '(no output)'}
                </pre>
              </div>
            )}

            <div style={{ marginTop: '16px' }}>
              <h4 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>Available Commands</h4>
              <div style={{ display: 'grid', gap: '8px' }}>
                {[
                  { cmd: 'daily', desc: 'Show daily report' },
                  { cmd: 'weekly', desc: 'Show weekly report' },
                  { cmd: 'monthly', desc: 'Show monthly report' },
                  { cmd: 'session', desc: 'Show per-session report' },
                  { cmd: 'blocks', desc: 'Show blocks report' },
                  { cmd: '--help', desc: 'View all options' },
                  { cmd: '--json', desc: 'Output as JSON (use with any report command)' }
                ].map((c) => (
                  <div key={c.cmd} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    backgroundColor: 'var(--bg-tertiary)',
                    borderRadius: 'var(--border-radius-sm)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '13px'
                  }}>
                    <code style={{ color: 'var(--accent-secondary)' }}>{`ccusage ${selectedAgent} ${c.cmd}`}</code>
                    <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-family)' }}>
                      {c.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-header">
            <div className="card-title">Data Locations</div>
          </div>
          <div className="form-help" style={{ marginBottom: '12px' }}>
            ccusage reads agent data from their default locations on your system. Click to open the folder.
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => window.electronAPI.app.getSystemInfo().then((i) => window.electronAPI.app.openPath(i.homeDir))}
          >
            Open Home Directory
          </button>
        </div>
      </div>
    </>
  );
}
