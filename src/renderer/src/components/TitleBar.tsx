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
        <span>ccusage Desktop</span>
        {isAlwaysOnTop && (
          <span className="badge badge-info" style={{ fontSize: '10px' }}>{t('titlebar.pinned')}</span>
        )}
      </div>
      <div className="title-bar-actions">
        <button
          className={`title-bar-btn ${isAlwaysOnTop ? 'active' : ''}`}
          onClick={handleToggleAlwaysOnTop}
          title={t('titlebar.toggleAlwaysOnTop')}
        >
          <svg viewBox="0 0 24 24">
            <path d="M12 17v5" />
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 0-2H8a1 1 0 0 0 0 2 1 1 0 0 1 1 1z" />
          </svg>
        </button>
        <button
          className="title-bar-btn"
          onClick={handleMinimize}
          title={t('titlebar.minimize')}
        >
          <svg viewBox="0 0 24 24">
            <path d="M5 12h14" />
          </svg>
        </button>
        <button
          className="title-bar-btn"
          onClick={handleToggleMaximize}
          title={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
        >
          {isMaximized ? (
            <svg viewBox="0 0 24 24">
              <rect x="8" y="8" width="11" height="11" rx="1.5" />
              <path d="M16 8V6.5A1.5 1.5 0 0 0 14.5 5h-9A1.5 1.5 0 0 0 4 6.5v9A1.5 1.5 0 0 0 5.5 17H8" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24">
              <rect x="5" y="5" width="14" height="14" rx="1.5" />
            </svg>
          )}
        </button>
        <button
          className="title-bar-btn close"
          onClick={handleClose}
          title={t('titlebar.close')}
        >
          <svg viewBox="0 0 24 24">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
