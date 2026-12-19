import { useEffect, useRef } from 'react';

type BackHandlerFn = () => boolean | void;

interface BackHandlerEntry {
  id: number;
  priority: number;
  handler: BackHandlerFn;
}

const handlers: BackHandlerEntry[] = [];
let nextId = 1;

/**
 * Registers a back-button handler ordered by priority (higher first) and LIFO within the same priority.
 * Return `false` from handler to let the next lower handler process the back press.
 */
export function registerBackHandler(priority: number, handler: BackHandlerFn): () => void {
  const entry: BackHandlerEntry = {
    id: nextId++,
    priority,
    handler
  };
  handlers.push(entry);

  return () => {
    const idx = handlers.findIndex((item) => item.id === entry.id);
    if (idx !== -1) {
      handlers.splice(idx, 1);
    }
  };
}

/**
 * Dispatches a back press to the highest-priority / most-recently-mounted active handler.
 * Returns `true` if a handler consumed the event, `false` otherwise.
 */
export function dispatchBackAction(): boolean {
  const snapshot = [...handlers].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.id - a.id;
  });

  for (const entry of snapshot) {
    const result = entry.handler();
    if (result !== false) {
      return true;
    }
  }
  return false;
}

/**
 * Declarative React hook that keeps a back handler active while `enabled` is true.
 */
export function useBackHandler(enabled: boolean, onBack: BackHandlerFn, priority = 50): void {
  const onBackRef = useRef<BackHandlerFn>(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    return registerBackHandler(priority, () => onBackRef.current());
  }, [enabled, priority]);
}
