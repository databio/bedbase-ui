import { useSyncExternalStore } from 'react';

// Most crawlers run the page's code but never touch the page. Work that costs a
// download waits for the first real action of a visitor.
//
// There is no 'scroll' here: the browser also fires that one, marked as trusted,
// when a script scrolls. A person who scrolls uses one of these.
const ACTIONS = ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown'] as const;

let acted = false;
const listeners = new Set<() => void>();

function onAction(event: Event) {
  if (!event.isTrusted) return;
  acted = true;
  for (const name of ACTIONS) window.removeEventListener(name, onAction, true);
  for (const listener of listeners) listener();
}

/** Start listening. Call this once, when the page loads. */
export function watchForVisitor() {
  for (const name of ACTIONS) window.addEventListener(name, onAction, { capture: true, passive: true });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True once the visitor has moved the pointer, scrolled, touched or typed. */
export function useVisitorActed(): boolean {
  return useSyncExternalStore(subscribe, () => acted);
}
