import './electron-stub';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/noto-serif-sc';
import App from './App';
import { resolveInitialTheme, THEME_STORAGE_KEY } from './utils/theme';
import './styles/global.css';

// Apply the last saved preference before the first render: explicit light/dark
// never flashes the OS theme, while system follows the current OS setting.
let storedPreference: string | null = null;
try {
  storedPreference = window.localStorage.getItem(THEME_STORAGE_KEY);
} catch {
  // Storage can be unavailable; fall back to the system preference.
}
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.dataset.theme = resolveInitialTheme(storedPreference, prefersDark);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>
);
