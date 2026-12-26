import { useCallback, useEffect, useRef } from 'react';

/**
 * Manages a single-slot AbortController that aborts any previous in-flight
 * request when `nextSignal()` is called and automatically aborts on unmount.
 */
export function useAbortableRequest() {
  const controllerRef = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  const nextSignal = useCallback((): AbortSignal => {
    controllerRef.current?.abort();
    const ctrl = new AbortController();
    controllerRef.current = ctrl;
    return ctrl.signal;
  }, []);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  return { nextSignal, abort };
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return e.name === 'AbortError' || (typeof e.message === 'string' && e.message.includes('aborted'));
}
