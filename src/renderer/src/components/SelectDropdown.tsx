import { useId, useLayoutEffect, useState } from 'react';
import { usePicker } from '../hooks/use-picker';

interface SelectDropdownProps {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  align?: 'left' | 'right';
  themeIcons?: boolean;
  formatLabel: (value: string) => string;
}

function ThemeIcon({ value }: { value: string }) {
  const path = value === 'dark' ? 'M20 14A9 9 0 0 1 10 4a9 9 0 1 0 10 10Z'
    : value === 'light' ? 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M19 5l-1.5 1.5 M6.5 17.5L5 19'
      : 'M3 4h18v13H3z M12 17v3 M8 20h8';
  return <svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

export default function SelectDropdown({ options, value, onChange, label, align = 'left', themeIcons, formatLabel }: SelectDropdownProps) {
  const { root, trigger, panel, open, setOpen, dismiss } = usePicker(align);
  const [active, setActive] = useState(0);
  const id = useId();

  function show() {
    setActive(Math.max(0, options.indexOf(value)));
    setOpen(true);
  }
  function choose(option: string) {
    onChange(option);
    dismiss();
  }
  useLayoutEffect(() => {
    if (open) panel.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active, panel]);

  return <div className="picker" ref={root}>
    <button type="button" ref={trigger} className="select-trigger" role="combobox"
      aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + active : undefined}
      onClick={() => open ? dismiss() : show()}
      onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!open) show();
          else setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
        } else if (open && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          choose(options[active]);
        } else if (open && (e.key === 'Home' || e.key === 'End')) {
          e.preventDefault();
          setActive(e.key === 'Home' ? 0 : options.length - 1);
        }
      }}>
      {themeIcons && <ThemeIcon value={value} />}
      <span className="select-trigger-value">{formatLabel(value)}</span>
      <svg className="picker-arrow" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {open && <div className="picker-panel select-dropdown" ref={panel} role="listbox" id={id} aria-label={label}>
      {options.map((opt, i) => <div key={opt} id={id + i} role="option" aria-selected={opt === value}
        className={'select-option' + (i === active ? ' cursor' : '')}
        onMouseDown={e => e.preventDefault()} onClick={() => choose(opt)}>
        {themeIcons && <ThemeIcon value={opt} />}
        <span className="select-option-label">{formatLabel(opt)}</span>
        {value === opt && <svg className="select-option-check" aria-hidden="true" width="16" height="16"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          strokeLinejoin="round"><path d="M4 12l5 5L20 6" /></svg>}
      </div>)}
    </div>}
  </div>;
}
