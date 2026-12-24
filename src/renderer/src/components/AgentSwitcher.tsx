import { useId, useLayoutEffect, useState } from 'react';
import { ALL_AGENTS, AVAILABLE_AGENTS } from '@shared/constants';
import { useI18n } from '@renderer/i18n';
import { usePicker } from '../hooks/use-picker';
import '../styles/switcher.css';

type Agent = typeof AVAILABLE_AGENTS[number];

const icons: Record<Agent, string> = {
  codex: 'codex-color.svg', claude: 'claude-color.svg', opencode: 'opencode.svg', pi: 'pi.svg',
  amp: 'amp-color.svg', codebuff: 'codebuff.png', copilot: 'githubcopilot.svg', droid: 'droid.svg',
  gemini: 'gemini-color.svg', goose: 'goose.svg', hermes: 'hermes.png', kilo: 'kilocode.svg',
  kimi: 'kimi-color.svg', openclaw: 'openclaw-color.svg', qwen: 'qwen-color.svg',
  antigravity: 'antigravity-color.svg', grok: 'grok.svg', zcode: 'zcode.png', cline: 'cline.svg', dsh: 'dsh.svg'
};
const monochrome = new Set(['opencode', 'pi', 'copilot', 'goose', 'kilo', 'grok', 'cline', 'dsh']);
const names: Record<Agent, string> = {
  codex: 'Codex', claude: 'Claude Code', opencode: 'OpenCode', pi: 'Pi', amp: 'Amp',
  codebuff: 'Codebuff', copilot: 'GitHub Copilot', droid: 'Droid', gemini: 'Gemini CLI',
  goose: 'Goose', hermes: 'Hermes', kilo: 'Kilo Code', kimi: 'Kimi', openclaw: 'OpenClaw',
  qwen: 'Qwen Code', antigravity: 'Antigravity', grok: 'Grok', zcode: 'ZCode', cline: 'Cline', dsh: 'DSH'
};

function Glyph({ path }: { path: string }) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

function Mark({ id }: { id: string }) {
  if (id === ALL_AGENTS) return <Glyph path="M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z" />;
  const icon = Object.hasOwn(icons, id) ? icons[id as Agent] : undefined;
  return icon ? <img alt="" className={monochrome.has(id) ? 'mono' : ''} src={`./agents/${icon}`} />
    : <span className="sw-letter" aria-hidden="true">{id[0].toUpperCase()}</span>;
}

/** Human-readable agent label; shared by the switcher and dashboard metadata. */
export function getAgentLabel(id: string, allAgentsLabel: string): string {
  if (id === ALL_AGENTS) return allAgentsLabel;
  return Object.hasOwn(names, id) ? names[id as Agent] : id;
}

interface Props {
  value: string;
  onChange: (agent: string) => void;
  options: readonly string[];
  align?: 'left' | 'right';
  label?: string;
}

export default function AgentSwitcher({ value, onChange, options, align = 'right', label: fieldLabel }: Props) {
  const { t } = useI18n();
  const [recent, setRecent] = useState<string[]>([]);
  const { root, trigger, panel, open, setOpen, dismiss } = usePicker(align);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('');
  const listId = useId();
  const label = (id: string) => getAgentLabel(id, t('common.allAgents'));
  const agents = options.filter(id => id !== ALL_AGENTS);
  const match = (id: string) => {
    const term = query.toLowerCase().replace(/\s/g, '');
    return [label(id), id].some(name => {
      let offset = 0;
      for (const char of name.toLowerCase()) {
        if (char === term[offset]) offset++;
      }
      return offset === term.length;
    });
  };
  const first = recent.filter(id => agents.includes(id) && match(id));
  const rest = agents.filter(id => !recent.includes(id) && match(id));
  const visible = [...(match(ALL_AGENTS) ? [ALL_AGENTS] : []), ...first, ...rest];
  const current = visible.includes(active) ? active : visible[0];

  useLayoutEffect(() => {
    if (!open) return;
    const list = document.getElementById(listId);
    const selected = document.getElementById(listId + current);
    if (list && selected) {
      const offset = selected.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (offset < 0) list.scrollTop += offset;
      if (offset + selected.offsetHeight > list.clientHeight) list.scrollTop += offset + selected.offsetHeight - list.clientHeight;
    }
  }, [open, listId, current]);

  function toggle(show: boolean) {
    setQuery('');
    setActive(show ? value : '');
    if (show) setOpen(true);
    else dismiss();
  }
  function choose(id: string) {
    if (id !== ALL_AGENTS) setRecent([id, ...recent.filter(item => item !== id)].slice(0, 3));
    onChange(id);
    toggle(false);
  }
  const row = (id: string) => {
    return <div key={id} id={listId + id} role="option" aria-selected={id === value}
      className={'sw-row' + (current === id ? ' cursor' : '')}
      onMouseDown={e => e.preventDefault()} onClick={() => choose(id)}>
      <Mark id={id} /><span className="sw-label">{label(id)}</span>
      <span className="sw-tick">{id === value && <Glyph path="M4 12l5 5L20 6" />}</span>
    </div>;
  };
  return <div ref={root} className="picker switcher"
    onKeyDown={e => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) { toggle(true); return; }
        if (!visible.length) return;
        const id = visible[(visible.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length];
        setActive(id);
      } else if (open && e.target !== trigger.current && e.key === 'Enter') {
        e.preventDefault();
        if (current) choose(current);
      }
    }}>
    <button ref={trigger} type="button" className="sw-trigger" aria-label={fieldLabel && fieldLabel + ' ' + label(value)} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} onClick={() => toggle(!open)}>
      <Mark id={value} /><span className="sw-label">{label(value)}</span><Glyph path="M6 9l6 6 6-6" />
    </button>
    {open && <div className="picker-panel sw-menu" ref={panel} data-height="394">
      <label className="sw-input">
        <Glyph path="M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0" />
        <input autoFocus role="combobox" aria-controls={listId} aria-expanded="true"
          aria-activedescendant={current ? listId + current : undefined}
          aria-label={t('switch.find')} placeholder={t('switch.find')} value={query}
          onChange={e => { setQuery(e.target.value); setActive(''); }} />
      </label>
      <div className="sw-list" role="listbox" id={listId}
        aria-label={t('nav.agents')} aria-activedescendant={current ? listId + current : undefined}>
        {match(ALL_AGENTS) && row(ALL_AGENTS)}
        {!!first.length && <div className="sw-group">{t('switch.recent')}</div>}
        {first.map(row)}
        {!!rest.length && <>
          <div className="sw-group">{t(first.length ? 'switch.other' : 'nav.agents')}</div>
          {rest.map(row)}
        </>}
        {!visible.length && <div className="sw-empty">{t('switch.empty')}</div>}
      </div>
    </div>}
  </div>;
}
