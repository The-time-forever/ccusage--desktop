import { useState, useId, useMemo } from 'react';
import { usePicker } from '../hooks/use-picker';
import { useI18n } from '@renderer/i18n';
import { formatMonthYear, getWeekdayLabels } from '@renderer/i18n/format';

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  align?: 'left' | 'right';
}

function formatDate(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseDate(str: string): Date | null {
  if (!str) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export default function DatePicker({ value, onChange, label, align = 'left' }: DatePickerProps) {
  const { language, t } = useI18n();
  const { root, trigger, panel, open, setOpen, dismiss } = usePicker(align);
  const id = useId();
  const [viewDate, setViewDate] = useState(() => {
    const d = parseDate(value);
    return d ? new Date(d.getFullYear(), d.getMonth(), 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  });
  const weekdayLabels = useMemo(() => getWeekdayLabels(language), [language]);

  const today = new Date();
  const selected = parseDate(value);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1);
  const startDay = firstDayOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<{ day: number | null; date?: Date }> = [];
  for (let i = 0; i < startDay; i++) {
    cells.push({ day: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, date: new Date(year, month, d) });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null });
  }

  const handlePrevMonth = () => {
    setViewDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(year, month + 1, 1));
  };

  const handleSelectDay = (d: number) => {
    onChange(formatDate(year, month, d));
    dismiss();
  };

  const handleClear = () => {
    onChange('');
    dismiss();
  };

  const handleToday = () => {
    const d = new Date();
    onChange(formatDate(d.getFullYear(), d.getMonth(), d.getDate()));
    dismiss();
  };

  return (
    <div ref={root} className="picker">
      <button
        type="button"
        ref={trigger}
        className="date-picker-trigger"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label + ' ' + value}
        aria-controls={open ? id : undefined}
      >
        <span className="date-picker-value">{value || t('datePicker.placeholder')}</span>
        <svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18" />
        </svg>
      </button>

      {open && (
        <div className="picker-panel date-picker-panel" ref={panel} id={id} role="dialog" aria-label={label}>
          <div className="date-picker-header">
            <button type="button" className="date-picker-nav" onClick={handlePrevMonth} aria-label={t('datePicker.previousMonth')}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3.5L5.5 8 10 12.5" />
              </svg>
            </button>
            <span className="date-picker-title">{formatMonthYear(language, year, month)}</span>
            <button type="button" className="date-picker-nav" onClick={handleNextMonth} aria-label={t('datePicker.nextMonth')}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 3.5L10.5 8 6 12.5" />
              </svg>
            </button>
          </div>

          <div className="date-picker-weekdays">
            {weekdayLabels.map((d) => (
              <span key={d} className="date-picker-weekday">{d}</span>
            ))}
          </div>

          <div className="date-picker-grid">
            {cells.map((cell, i) => {
              if (cell.day === null || !cell.date) {
                return <div key={`empty-${i}`} className="date-picker-cell-empty" />;
              }
              const isSelected = selected && isSameDay(cell.date, selected);
              const isToday = isSameDay(cell.date, today);
              return (
                <button
                  key={cell.day}
                  type="button"
                  className={`date-picker-cell ${isSelected ? 'date-picker-cell-selected' : ''} ${isToday ? 'date-picker-cell-today' : ''}`}
                  onClick={() => handleSelectDay(cell.day!)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="date-picker-actions">
            <button type="button" className="date-picker-action" onClick={handleToday}>{t('common.today')}</button>
            <button type="button" className="date-picker-action" onClick={handleClear}>{t('common.clear')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
