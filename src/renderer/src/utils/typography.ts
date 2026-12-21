/**
 * Font stacks shared with canvas renderers (ECharts).
 *
 * Canvas text is painted outside the DOM cascade, so CSS variables such as
 * `var(--font-serif)` cannot be resolved there. Chart options must receive
 * literal family names instead.
 */
export const FONT_UI =
  "'Inter Variable', 'Inter', 'Noto Sans SC Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif";

// Inter / Source Serif 4 only cover Latin. Keep the bundled Noto CJK families
// ahead of the OS fallbacks so canvas text matches DOM text on every platform
// instead of switching between Songti/PingFang (macOS) and SimSun/YaHei
// (Windows).
export const FONT_DISPLAY =
  "'Source Serif 4 Variable', 'Source Serif 4', 'Source Serif Pro', 'Noto Serif SC Variable', Georgia, 'Times New Roman', 'Songti SC', 'Noto Serif SC', SimSun, serif";
