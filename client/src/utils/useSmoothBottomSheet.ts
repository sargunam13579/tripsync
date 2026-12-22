import React, { useRef, useState } from 'react';

interface UseSmoothBottomSheetOptions {
  minHeight: number;
  maxHeight: number;
  isExpanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onDismiss?: () => void;
  disabled?: boolean;
}

interface DragState {
  startX: number;
  startY: number;
  startHeight: number;
  lastY: number;
  lastTime: number;
  axis: 'none' | 'x' | 'y';
  currentH: number;
}

/**
 * Reusable 60 FPS direction-locked finger-following bottom sheet drag hook.
 * Locks horizontal swipes to 'x' so pill strips scroll freely, and vertical swipes to 'y'
 * so the sheet glides smoothly pixel-for-pixel with velocity-aware snapping.
 */
export function useSmoothBottomSheet({
  minHeight,
  maxHeight,
  isExpanded,
  onExpandedChange,
  onDismiss,
  disabled = false
}: UseSmoothBottomSheetOptions) {
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const justDraggedRef = useRef(false);
  const dragRef = useRef<DragState | null>(null);

  const safeMin = Math.max(0, minHeight);
  const safeMax = Math.max(safeMin + 40, maxHeight);
  const currentHeight = dragHeight !== null ? dragHeight : isExpanded ? safeMax : safeMin;
  const isDragging = dragHeight !== null;
  const progress = Math.max(0, Math.min(1, (currentHeight - safeMin) / Math.max(1, safeMax - safeMin)));

  const startDrag = (clientX: number, clientY: number) => {
    if (disabled) return;
    dragRef.current = {
      startX: clientX,
      startY: clientY,
      startHeight: isExpanded ? safeMax : safeMin,
      lastY: clientY,
      lastTime: performance.now(),
      axis: 'none',
      currentH: isExpanded ? safeMax : safeMin
    };
  };

  const updateDrag = (clientX: number, clientY: number, cancelEvent?: () => void) => {
    const drag = dragRef.current;
    if (!drag) return;

    const deltaX = clientX - drag.startX;
    const deltaY = drag.startY - clientY; // positive = dragging up

    if (drag.axis === 'none') {
      if (Math.abs(deltaX) > 6 && Math.abs(deltaX) > Math.abs(deltaY)) {
        drag.axis = 'x';
        return;
      }
      if (Math.abs(deltaY) > 5 && Math.abs(deltaY) >= Math.abs(deltaX)) {
        drag.axis = 'y';
      } else {
        return;
      }
    }

    if (drag.axis !== 'y') return;
    cancelEvent?.();

    const lowerClamp = onDismiss ? Math.max(0, safeMin - 96) : safeMin;
    const nextH = Math.max(lowerClamp, Math.min(safeMax + 18, drag.startHeight + deltaY));
    drag.currentH = nextH;
    drag.lastY = clientY;
    drag.lastTime = performance.now();
    setDragHeight(nextH);
  };

  const finishDrag = (clientY: number) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.axis !== 'y') return;

    const now = performance.now();
    const dt = Math.max(16, now - drag.lastTime);
    const vy = (clientY - drag.lastY) / dt; // positive = downward flick, negative = upward flick
    const finalH = drag.currentH;

    justDraggedRef.current = true;
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 140);

    setDragHeight(null);

    if (onDismiss && !isExpanded && (finalH < safeMin - 54 || vy > 0.55)) {
      onDismiss();
    } else if (vy < -0.28 || finalH > safeMin + (safeMax - safeMin) * 0.28) {
      onExpandedChange(true);
    } else {
      onExpandedChange(false);
    }
  };

  const dragHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      startDrag(t.clientX, t.clientY);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      updateDrag(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const t = e.changedTouches[0];
      finishDrag(t ? t.clientY : dragRef.current?.lastY ?? 0);
    },
    onTouchCancel: () => {
      dragRef.current = null;
      setDragHeight(null);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {}
      startDrag(e.clientX, e.clientY);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      updateDrag(e.clientX, e.clientY);
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      finishDrag(e.clientY);
    },
    onPointerCancel: () => {
      dragRef.current = null;
      setDragHeight(null);
    }
  };

  return {
    currentHeight,
    isDragging,
    progress,
    justDraggedRef,
    dragHandlers
  };
}
