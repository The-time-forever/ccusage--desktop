/**
 * Font stacks shared with canvas renderers (ECharts).
 *
 * Canvas text is painted outside the DOM cascade, so CSS variables such as
 * `var(--font-serif)` cannot be resolved there. Chart options must receive
 * literal family names instead.
 */
export const FONT_UI =
  "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const FONT_DISPLAY =
  "'Source Serif 4 Variable', 'Source Serif 4', 'Source Serif Pro', Georgia, 'Times New Roman', serif";
