import { useEffect, useState } from 'react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import TitleBar from './components/TitleBar';
import Sidebar from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import Reports from './pages/Reports';
import Agents from './pages/Agents';
import Settings from './pages/Settings';
import About from './pages/About';
import { AppConfig } from '@shared/types';
import { DEFAULT_CONFIG } from '@shared/constants';
import { I18nProvider } from './i18n';
import { resolveTheme, THEME_STORAGE_KEY } from './utils/theme';

export default function App() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [isInitialized, setIsInitialized] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const offInit = window.electronAPI.on('app:initialized', (args: unknown) => {
      const initData = args as { config?: AppConfig } | undefined;
      if (initData?.config) {
        setConfig(initData.config);
      }
    });

    const offNavigate = window.electronAPI.on('navigate', (path: unknown) => {
      if (typeof path === 'string') {
        navigate(path);
      }
    });

    const loadConfig = async () => {
      try {
        const savedConfig = await window.electronAPI.app.getConfig();
        setConfig(savedConfig);
      } catch (_err) {
        console.warn('Using default config');
      } finally {
        setIsInitialized(true);
      }
    };

    loadConfig();

    return () => {
      offInit?.();
      offNavigate?.();
    };
  }, [navigate]);

  useEffect(() => {
    if (!config.theme) return;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, config.theme);
    } catch {
      // Storage can be unavailable; theme still applies for this session.
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      document.documentElement.setAttribute(
        'data-theme',
        resolveTheme(config.theme, mediaQuery.matches)
      );
    };
    applyTheme();
    if (config.theme !== 'system') return;
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [config.theme]);

  if (!isInitialized) {
    return (
      <div className="app-container">
        <div className="loading-overlay">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  return (
    <I18nProvider language={config.language}>
      <div className="app-container">
        <TitleBar />
        <div className="main-layout">
          <Sidebar />
          <div className="content">
            <Routes>
              <Route path="/" element={<Dashboard config={config} />} />
              <Route path="/reports" element={<Reports config={config} />} />
              <Route path="/agents" element={<Agents />} />
              <Route path="/settings" element={<Settings config={config} onConfigChange={setConfig} />} />
              <Route path="/about" element={<About />} />
            </Routes>
          </div>
        </div>
      </div>
    </I18nProvider>
  );
}
