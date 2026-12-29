import { useRef, useCallback, useEffect } from 'react';

export function useLongPress(delayMs = 400) {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clear, [clear]);

  const getHandlers = useCallback(
    (onLongPress: () => void) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        clear();
        startPosRef.current = { x: e.clientX, y: e.clientY };
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          onLongPress();
        }, delayMs);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (!startPosRef.current || timerRef.current === null) return;
        const dx = Math.abs(e.clientX - startPosRef.current.x);
        const dy = Math.abs(e.clientY - startPosRef.current.y);
        if (dx > 10 || dy > 10) {
          clear();
        }
      },
      onPointerUp: () => {
        clear();
        startPosRef.current = null;
      },
      onPointerCancel: () => {
        clear();
        startPosRef.current = null;
      },
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    }),
    [clear, delayMs]
  );

  return { getHandlers };
}
