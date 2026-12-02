import { useEffect, useState, type RefObject } from 'react';

const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, [contenteditable=true]';
const OPEN_INSET_PX = 80;
const SHRUNK_PX = 150;

export interface KeyboardState {
  open: boolean;
  inset: number;
}

const isTyping = () => document.activeElement instanceof HTMLElement && document.activeElement.matches(TYPING);

export function useKeyboard(): KeyboardState {
  const [state, setState] = useState<KeyboardState>({ open: false, inset: 0 });
  useEffect(() => {
    const viewport = window.visualViewport;
    let tallest = window.innerHeight;
    let timer = 0;
    const update = () => {
      tallest = Math.max(tallest, window.innerHeight);
      const visible = viewport?.height ?? window.innerHeight;
      const inset = viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0;
      const open = isTyping() && (inset > OPEN_INSET_PX || tallest - visible > SHRUNK_PX);
      const next = open ? inset : 0;
      setState((current) => (current.open === open && current.inset === next ? current : { open, inset: next }));
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 60);
    };
    const rotate = () => {
      tallest = 0;
      later();
    };
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', rotate);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    return () => {
      window.clearTimeout(timer);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', rotate);
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return state;
}

const REVEAL_DELAY_MS = 320;
const MARGIN_PX = 20;

export function revealFocused(scroller: HTMLElement) {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !scroller.contains(field) || !field.matches(TYPING)) return;
  const viewport = window.visualViewport;
  const top = Math.max(scroller.getBoundingClientRect().top, viewport?.offsetTop ?? 0) + MARGIN_PX;
  const bottom = (viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - MARGIN_PX;
  const box = (field.closest('[data-field]') as HTMLElement | null) ?? field;
  const rect = box.getBoundingClientRect();
  if (rect.bottom > bottom) scroller.scrollBy({ top: rect.bottom - bottom, behavior: 'smooth' });
  else if (rect.top < top) scroller.scrollBy({ top: rect.top - top, behavior: 'smooth' });
}

export function useRevealOnFocus(scroller: RefObject<HTMLElement | null>, inset: number) {
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let timer = 0;
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || !event.target.matches(TYPING)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => revealFocused(root), REVEAL_DELAY_MS);
    };
    root.addEventListener('focusin', onFocus);
    return () => {
      window.clearTimeout(timer);
      root.removeEventListener('focusin', onFocus);
    };
  }, [scroller]);
  useEffect(() => {
    const root = scroller.current;
    if (!root || !inset) return;
    const timer = window.setTimeout(() => revealFocused(root), 60);
    return () => window.clearTimeout(timer);
  }, [scroller, inset]);
}
