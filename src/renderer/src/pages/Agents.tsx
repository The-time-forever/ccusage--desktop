import { useEffect, useState } from 'react';
import { AVAILABLE_AGENTS } from '@shared/constants';
import { useI18n } from '@renderer/i18n';

export default function Agents() {
  const { t } = useI18n();
  const [availableAgents, setAvailableAgents] = useState<string[]>([...AVAILABLE_AGENTS]);

  useEffect(() => {
    window.electronAPI.cli.getAvailableAgents().then((agents) => {
      if (agents?.length) setAvailableAgents(agents);
    }).catch(() => {});
  }, []);

  const openDocs = (agent: string) => {
    window.electronAPI.app.openExternal(`https://ccusage.com/guide/${agent}/`);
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
                onClick={() => openDocs(agent)}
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
