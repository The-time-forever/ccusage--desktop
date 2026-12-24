import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES, en, translate, zhCN } from '@shared/i18n';

/**
 * Copy guard: UI strings state facts directly instead of hedging. Keys are
 * intentionally not scanned — some key names (e.g. `*.estimatedCost`) are
 * stable identifiers, not user-visible text.
 */
const forbiddenCopy: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Estimate/Estimated', pattern: /\bEstimate(?:d|s)?\b/i },
  { label: 'Est.', pattern: /\bEst\./i },
  { label: 'possibly', pattern: /\bpossibly\b/i },
  { label: 'may be', pattern: /\bmay be\b/i },
  { label: 'could not', pattern: /\bcould not\b/i },
  { label: 'could not confirm', pattern: /could not confirm/i },
  { label: 'could not be verified', pattern: /could not be verified/i },
  { label: 'may undercount', pattern: /may undercount/i },
  { label: 'might', pattern: /\bmight\b/i },
  { label: 'probably', pattern: /\bprobably\b/i },
  { label: 'likely', pattern: /\blikely\b/i },
  { label: 'approximately/approx.', pattern: /\bapproximately\b|\bapprox\.?(?:\s|$)/i },
  { label: 'assume/assumption', pattern: /\bassum(?:e|es|ed|ing|ption)\b/i },
  { label: 'conservative', pattern: /\bconservative(?:ly)?\b/i },
  { label: 'rough/roughly', pattern: /\brough(?:ly)?\b/i },
  { label: 'uncertain', pattern: /\buncertain(?:ty)?\b/i },
  { label: '估算', pattern: /估算/ },
  { label: '估计', pattern: /估计/ },
  { label: '可能', pattern: /可能/ },
  { label: '保守', pattern: /保守/ },
  { label: '大概/大约', pattern: /大概|大约/ },
  { label: '粗略', pattern: /粗略/ },
  { label: '或许/也许', pattern: /或许|也许/ },
  { label: '无法确认/未能确认/不能确认', pattern: /无法确认|未能确认|不能确认/ },
  { label: '可能偏低/可能少计/可能漏', pattern: /可能偏低|可能少计|可能漏/ },
];

const dictionaries = [
  { language: 'en', dictionary: en },
  { language: 'zh-CN', dictionary: zhCN },
] as const;

describe('i18n copy audit', () => {
  it('keeps en and zh-CN key sets aligned with non-empty values', () => {
    expect(Object.keys(zhCN).sort()).toEqual(Object.keys(en).sort());
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'zh-CN']);
    for (const value of [...Object.values(en), ...Object.values(zhCN)]) {
      expect(typeof value).toBe('string');
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  for (const { language, dictionary } of dictionaries) {
    it(`states facts without defensive or conservative wording in ${language} values`, () => {
      const violations: string[] = [];
      for (const [key, value] of Object.entries(dictionary)) {
        for (const { label, pattern } of forbiddenCopy) {
          if (pattern.test(value)) {
            violations.push(`${language} ${key}: ${label} -> ${value}`);
          }
        }
      }
      expect(violations).toEqual([]);
    });
  }

  it('keeps required factual missing/failure copy and minimal agent ranking copy', () => {
    expect(en['reportWarning.pricing.title']).toBe('Pricing missing');
    expect(en['reportError.requestFailed']).toBe('Request failed');
    expect(en['chart.estimatedCost']).toBe('Cost');
    expect(zhCN['reportWarning.pricing.title']).toBe('缺少定价');
    expect(zhCN['reports.failedInvalidJson']).toContain('失败');
    expect(translate('en', 'chart.estimatedCost')).toBe('Cost');
    expect(translate('zh-CN', 'chart.estimatedCost')).toBe('费用');

    expect(en['dashboard.agentRanking.title']).toBe('Agents');
    expect(en['dashboard.agentRanking.meta']).toBe('{active} active · {supported} supported');
    expect(zhCN['dashboard.agentRanking.title']).toBe('代理');
    expect(zhCN['dashboard.agentRanking.meta']).toBe('{active} 个有记录 · {supported} 个支持');
  });
});
