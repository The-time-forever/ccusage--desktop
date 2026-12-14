import { useEffect, useState } from 'react';
import { useI18n } from '@renderer/i18n';

export default function TitleBar() {
  const { t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isAlwaysOnTop, setIsAlwaysOnTop] = useState(false);

  useEffect(() => {
    const checkState = async () => {
      try {
        const maximized = await window.electronAPI.window.isMaximized();
        const onTop = await window.electronAPI.window.isAlwaysOnTop();
        setIsMaximized(maximized);
        setIsAlwaysOnTop(onTop);
      } catch { /* ignore */ }
    };

    checkState();

    const offState = window.electronAPI.window.onStateChanged((data) => {
      setIsMaximized(data.maximized);
    });

    return () => {
      offState?.();
    };
  }, []);

  const handleMinimize = () => window.electronAPI.window.minimize();
  const handleToggleMaximize = () => {
    window.electronAPI.window.toggleMaximize().then(setIsMaximized);
  };
  const handleClose = () => window.electronAPI.window.close();
  const handleToggleAlwaysOnTop = () => {
    window.electronAPI.window.toggleAlwaysOnTop().then(setIsAlwaysOnTop);
  };

  return (
    <div className="title-bar">
      <div className="title-bar-title">
        <span>ccusage-Desktop</span>
        {isAlwaysOnTop && (
          <span className="badge badge-info" style={{ fontSize: '10px' }}>{t('titlebar.pinned')}</span>
        )}
      </div>
      <div className="title-bar-actions">
        <button
          className="title-bar-btn"
          onClick={handleToggleAlwaysOnTop}
          title={t('titlebar.toggleAlwaysOnTop')}
        >
          <svg viewBox="0 0 24 24">
            {isAlwaysOnTop ? (
              <path d="M3 3h18v18H3V3zm2 2v14h14V5H5zm2 4h10v2h-4v4h2v2h-4v-2H9v-2h2V9H7V7z" />
            ) : (
              <path d="M16 12H4V4h12v8zm2-10H2v12h2V4h14V2zm4 4v14H8v-2h12V6h2z" />
            )}
          </svg>
        </button>
        <button
          className="title-bar-btn"
          onClick={handleMinimize}
          title={t('titlebar.minimize')}
        >
          <svg viewBox="0 0 12 12">
            <path d="M0 6h12" strokeWidth="2" />
          </svg>
        </button>
        <button
          className="title-bar-btn"
          onClick={handleToggleMaximize}
          title={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
        >
          {isMaximized ? (
            <svg viewBox="0 0 12 12">
              <path d="M2 2h6v2h2v6H4V8H2V2zm2 2v4h4V4H4z" />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12">
              <path d="M1 1h10v10H1V1zm1 1v8h8V2H2z" />
            </svg>
          )}
        </button>
        <button
          className="title-bar-btn close"
          onClick={handleClose}
          title={t('titlebar.close')}
        >
          <svg viewBox="0 0 12 12">
            <path d="M1 1l10 10M11 1L1 11" strokeWidth="1.5" />
          </svg>
        </button>
      </div>
    </div>
  );
}
