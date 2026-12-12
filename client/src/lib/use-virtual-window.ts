import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface VirtualRange {
  start: number;
  end: number;
  paddingTop: number;
  totalHeight: number;
}

const EMPTY: VirtualRange = { start: 0, end: 0, paddingTop: 0, totalHeight: 0 };

/**
 * Lightweight fixed-row windowing. There is no dependency and no per-row blur,
 * so mid-range Android devices keep a smooth list even with thousands of rows.
 */
export function useVirtualWindow(
  scrollRef: RefObject<HTMLElement>,
  listRef: RefObject<HTMLElement>,
  count: number,
  rowHeight: number,
  overscan = 8,
): VirtualRange {
  const [range, setRange] = useState<VirtualRange>(() => ({
    start: 0,
    end: Math.min(count, 20),
    paddingTop: 0,
    totalHeight: count * rowHeight,
  }));

  const recalc = useCallback(() => {
    const scroller = scrollRef.current;
    const list = listRef.current;
    if (!scroller || !list || count === 0) {
      setRange(EMPTY);
      return;
    }

    const scrollerRect = scroller.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    const listTop = listRect.top - scrollerRect.top + scroller.scrollTop;
    const viewportTop = Math.max(0, scroller.scrollTop - listTop);
    const viewportHeight = scroller.clientHeight;
    const start = Math.max(0, Math.floor(viewportTop / rowHeight) - overscan);
    const end = Math.min(count, Math.ceil((viewportTop + viewportHeight) / rowHeight) + overscan);
    const next = { start, end, paddingTop: start * rowHeight, totalHeight: count * rowHeight };
    setRange((current) =>
      current.start === next.start &&
      current.end === next.end &&
      current.paddingTop === next.paddingTop &&
      current.totalHeight === next.totalHeight
        ? current
        : next,
    );
  }, [count, listRef, overscan, rowHeight, scrollRef]);

  useLayoutEffect(() => {
    recalc();
  }, [recalc]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        recalc();
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(onScroll);
    observer.observe(scroller);
    if (listRef.current) observer.observe(listRef.current);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [listRef, recalc, scrollRef]);

  return range;
}

export function rowHeightFor(
  density: 'comfortable' | 'compact' | undefined,
  textSize: 'small' | 'default' | 'large' | undefined,
): number {
  const base = density === 'compact' ? 60 : 72;
  const scale = textSize === 'large' ? 1.12 : textSize === 'small' ? 0.94 : 1;
  return Math.round(base * scale);
}
