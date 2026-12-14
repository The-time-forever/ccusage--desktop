import { useEffect, useState } from 'react';
import { AVAILABLE_AGENTS } from '@shared/constants';
import { useI18n } from '@renderer/i18n';

/** Official project sites for the agent harnesses the kernel supports. */
const AGENT_HOMEPAGES: Record<string, string> = {
  codex: 'https://openai.com/codex/',
  claude: 'https://www.anthropic.com/claude-code',
  opencode: 'https://opencode.ai/',
  pi: 'https://pi.dev/',
  amp: 'https://ampcode.com/',
  codebuff: 'https://codebuff.com/',
  copilot: 'https://github.com/features/copilot',
  droid: 'https://factory.ai/',
  gemini: 'https://github.com/google-gemini/gemini-cli',
  goose: 'https://block.github.io/goose/',
  hermes: 'https://github.com/NousResearch/hermes-agent',
  kilo: 'https://kilo.ai/',
  kimi: 'https://github.com/MoonshotAI/kimi-cli',
  openclaw: 'https://openclaw.ai/',
  qwen: 'https://github.com/QwenLM/qwen-code',
  antigravity: 'https://antigravity.google/',
  grok: 'https://x.ai/cli/',
  zcode: 'https://zcode.z.ai/',
  cline: 'https://cline.bot/',
  dsh: 'https://github.com/deepseek-ai/deepseek-harness'
};

export default function Agents() {
  const { t } = useI18n();
  const [availableAgents, setAvailableAgents] = useState<string[]>([...AVAILABLE_AGENTS]);

  useEffect(() => {
    window.electronAPI.cli.getAvailableAgents().then((agents) => {
      if (agents?.length) setAvailableAgents(agents);
    }).catch(() => {});
  }, []);

  const openHomepage = (agent: string) => {
    window.electronAPI.app.openExternal(
      AGENT_HOMEPAGES[agent] ?? `https://ccusage.com/guide/${agent}/`
    );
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
          <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '16px' }}>
            {t('agents.supportedBody')}
          </p>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '8px'
          }}>
            {availableAgents.map((agent) => (
              <button
                key={agent}
                className="btn btn-outline btn-sm"
                style={{ justifyContent: 'center' }}
                onClick={() => openHomepage(agent)}
              >
                {agent}
              </button>
            ))}
          </div>
        </div>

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
