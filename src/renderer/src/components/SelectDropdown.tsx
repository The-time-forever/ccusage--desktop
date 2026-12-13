import React, { useState, useRef, useEffect, useCallback } from 'react';

interface SelectDropdownProps {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
  align?: 'left' | 'right';
}

export default function SelectDropdown({ options, value, onChange, placeholder, style, align = 'left' }: SelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleClickOutside = useCallback((e: MouseEvent) => {
    if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
      setOpen(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
    return undefined;
  }, [open, handleClickOutside]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen((o) => !o);
    } else if (e.key === 'ArrowDown' && !open) {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', ...style }}>
      <button
        type="button"
        className={`select-trigger ${open ? 'select-trigger-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="select-trigger-value">{value || placeholder || 'Select…'}</span>
      </button>

      {open && (
        <div
          className="select-dropdown"
          role="listbox"
          style={align === 'right' ? { left: 'auto', right: 0 } : undefined}
        >
          {options.map((opt) => {
            const selected = opt === value;
            return (
              <div
                key={opt}
                role="option"
                aria-selected={selected}
                className={`select-option ${selected ? 'select-option-selected' : ''}`}
                onClick={() => {
                  onChange(opt);
                  setOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onChange(opt);
                    setOpen(false);
                  }
                }}
                tabIndex={0}
              >
                <span className="select-option-check">
                  {selected && (
                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="12" height="12">
                      <path d="M2.5 6.5l2.5 2.5 4.5-5" />
                    </svg>
                  )}
                </span>
                <span className="select-option-label">{opt}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
