import { useLayoutEffect, useRef, useState } from 'react';

export function usePicker(align: 'left' | 'right') {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function dismiss() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (!open) return;
    const host = root.current!;
    const button = trigger.current!;
    const menu = panel.current!;
    const bounds = host.closest('.content-body') ?? document.documentElement;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const clip = bounds.getBoundingClientRect();
      const left = clip.left + 8;
      const right = clip.left + bounds.clientWidth - 8;
      menu.style.maxWidth = Math.max(0, right - left) + 'px';
      const width = menu.offsetWidth;
      const preferred = align === 'right' ? rect.right - width : rect.left;
      const x = Math.max(left, Math.min(preferred, right - width));
      menu.style.left = x - host.getBoundingClientRect().left + 'px';

      // Reserve 6px next to the trigger and 8px at the scroll boundary.
      const above = rect.top - clip.top - 14;
      const below = clip.top + bounds.clientHeight - rect.bottom - 14;
      const height = Number(menu.dataset.height) || menu.scrollHeight + 2;
      const up = below < height && above > below;
      menu.classList.toggle('above', up);
      menu.style.maxHeight = Math.max(0, Math.min(height, up ? above : below)) + 'px';
      menu.style.transformOrigin = (align === 'right' ? 'right' : 'left') + (up ? ' bottom' : ' top');
    };
    const outside = (e: Event) => {
      if (!host.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        dismiss();
      }
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(bounds);
    observer.observe(button);
    observer.observe(menu);
    bounds.addEventListener('scroll', position);
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    host.addEventListener('keydown', escape);
    return () => {
      observer.disconnect();
      bounds.removeEventListener('scroll', position);
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      host.removeEventListener('keydown', escape);
    };
  }, [open, align]);

  return { root, trigger, panel, open, setOpen, dismiss };
}
