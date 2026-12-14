import { useEffect, useState } from 'react';
import { AVAILABLE_AGENTS } from '@shared/constants';
import { CliExecutionResult } from '@shared/types';
import type { TranslationKey } from '@shared/i18n';
import { useI18n } from '@renderer/i18n';

const AGENT_INFO: Record<string, { descKey: TranslationKey; docs: string }> = {
  codex: { descKey: 'agents.description.codex', docs: 'https://ccusage.com/guide/codex/' },
  claude: { descKey: 'agents.description.claude', docs: 'https://ccusage.com/guide/claude/' },
  opencode: { descKey: 'agents.description.opencode', docs: 'https://ccusage.com/guide/opencode/' },
  pi: { descKey: 'agents.description.pi', docs: 'https://ccusage.com/guide/pi/' },
  amp: { descKey: 'agents.description.amp', docs: 'https://ccusage.com/guide/amp/' },
  codebuff: { descKey: 'agents.description.codebuff', docs: 'https://ccusage.com/guide/codebuff/' },
  copilot: { descKey: 'agents.description.copilot', docs: 'https://ccusage.com/guide/copilot/' },
  droid: { descKey: 'agents.description.droid', docs: 'https://ccusage.com/guide/droid/' },
  gemini: { descKey: 'agents.description.gemini', docs: 'https://ccusage.com/guide/gemini/' },
  goose: { descKey: 'agents.description.goose', docs: 'https://ccusage.com/guide/goose/' },
  hermes: { descKey: 'agents.description.hermes', docs: 'https://ccusage.com/guide/hermes/' },
  kilo: { descKey: 'agents.description.kilo', docs: 'https://ccusage.com/guide/kilo/' },
  kimi: { descKey: 'agents.description.kimi', docs: 'https://ccusage.com/guide/kimi/' },
  openclaw: { descKey: 'agents.description.openclaw', docs: 'https://ccusage.com/guide/openclaw/' },
  qwen: { descKey: 'agents.description.qwen', docs: 'https://ccusage.com/guide/qwen/' },
  antigravity: { descKey: 'agents.description.antigravity', docs: 'https://ccusage.com/guide/antigravity/' },
  grok: { descKey: 'agents.description.grok', docs: 'https://ccusage.com/guide/grok/' },
  zcode: { descKey: 'agents.description.zcode', docs: 'https://ccusage.com/guide/zcode/' },
  cline: { descKey: 'agents.description.cline', docs: 'https://ccusage.com/guide/cline/' },
  dsh: { descKey: 'agents.description.dsh', docs: 'https://ccusage.com/guide/dsh/' }
};

const AGENT_COMMANDS: ReadonlyArray<{ cmd: string; descKey: TranslationKey }> = [
  { cmd: 'daily', descKey: 'agents.command.daily' },
  { cmd: 'weekly', descKey: 'agents.command.weekly' },
  { cmd: 'monthly', descKey: 'agents.command.monthly' },
  { cmd: 'session', descKey: 'agents.command.session' },
  { cmd: 'blocks', descKey: 'agents.command.blocks' },
  { cmd: '--help', descKey: 'agents.command.help' },
  { cmd: '--json', descKey: 'agents.command.json' }
];

export default function Agents() {
  const { t } = useI18n();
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
    window.electronAPI.app.openExternal(info?.docs ?? `https://ccusage.com/guide/${agent}/`);
  };

  return (
    <>
      <div className="content-header">
        <h1>{t('agents.title')}</h1>
        <p>{t('agents.subtitle')}</p>
      </div>
      <div className="content-body">
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('agents.supported')}</div>
            <div>
              <span className="badge badge-info">{t('agents.available', { count: availableAgents.length })}</span>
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
                  {AGENT_INFO[selectedAgent]
                    ? t(AGENT_INFO[selectedAgent].descKey)
                    : t('agents.defaultDescription')}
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
                      {t('agents.testing')}
                    </>
                  ) : (
                    t('agents.testAdapter')
                  )}
                </button>
                <button className="btn btn-outline btn-sm" onClick={() => openDocs(selectedAgent)}>
                  {t('common.documentation')}
                </button>
              </div>
            </div>

            {testResult[selectedAgent] && (
              <div style={{ marginTop: '12px' }}>
                <div style={{ marginBottom: '8px', display: 'flex', gap: '8px' }}>
                  {testResult[selectedAgent].success ? (
                    <span className="badge badge-success">{t('agents.adapterWorking')}</span>
                  ) : (
                    <span className="badge badge-error">
                      {t('agents.adapterFailed', { code: testResult[selectedAgent].exitCode })}
                    </span>
                  )}
                  <span className="badge badge-info">{testResult[selectedAgent].durationMs}ms</span>
                </div>
                <pre className={`terminal-output ${!testResult[selectedAgent].success ? 'error' : ''}`} style={{ maxHeight: '300px' }}>
                  {testResult[selectedAgent].stdout || testResult[selectedAgent].stderr || t('common.noOutput')}
                </pre>
              </div>
            )}

            <div style={{ marginTop: '16px' }}>
              <h4 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>{t('agents.availableCommands')}</h4>
              <div style={{ display: 'grid', gap: '8px' }}>
                {AGENT_COMMANDS.map((c) => (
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
                      {t(c.descKey)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('agents.dataLocations')}</div>
          </div>
          <div className="form-help" style={{ marginBottom: '12px' }}>
            {t('agents.dataLocationsHelp')}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => window.electronAPI.app.getSystemInfo().then((i) => window.electronAPI.app.openPath(i.homeDir))}
          >
            {t('agents.openHomeDirectory')}
          </button>
        </div>
      </div>
    </>
  );
}
