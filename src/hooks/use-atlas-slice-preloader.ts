'use client';

// Layer 4: Atlas Slice Preloader & Ring Buffer (<180 lines)
import { useEffect, useRef, useCallback } from 'react';

interface UseAtlasSlicePreloaderOptions {
  moduleCode: string;
  seriesId: number;
  currentSliceSort: number;
  totalSlices: number;
  activeLayerName?: string | null;
  lookaroundRadius?: number;
}

export function useAtlasSlicePreloader({
  moduleCode,
  seriesId,
  currentSliceSort,
  totalSlices,
  activeLayerName,
  lookaroundRadius = 5,
}: UseAtlasSlicePreloaderOptions) {
  const imageCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const maskCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const lastDirectionRef = useRef<number>(1);
  const prevSliceRef = useRef<number>(currentSliceSort);

  // Evict slices furthest from current index when cache exceeds limit
  const pruneCache = useCallback((cache: Map<number, HTMLImageElement>, current: number, maxCapacity = 50) => {
    if (cache.size <= maxCapacity) return;
    const entries = Array.from(cache.keys()).sort(
      (a, b) => Math.abs(b - current) - Math.abs(a - current)
    );
    while (cache.size > maxCapacity && entries.length > 0) {
      const furthest = entries.shift();
      if (furthest !== undefined) {
        cache.delete(furthest);
      }
    }
  }, []);

  // Preload a single slice image with off-thread decoding
  const preloadSlice = useCallback(
    (sliceSort: number) => {
      if (!moduleCode || !seriesId || sliceSort < 1 || sliceSort > totalSlices) return;
      if (imageCacheRef.current.has(sliceSort)) return;

      const url = `/api/anatomy/image?module=${moduleCode}&series=${seriesId}&slice=${sliceSort}`;
      const img = new Image();
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
      imageCacheRef.current.set(sliceSort, img);
    },
    [moduleCode, seriesId, totalSlices]
  );

  // Preload a single mask layer image with off-thread decoding
  const preloadMask = useCallback(
    (sliceSort: number, layer: string) => {
      if (!moduleCode || !layer || sliceSort < 1 || sliceSort > totalSlices) return;
      const maskKey = sliceSort;
      if (maskCacheRef.current.has(maskKey)) return;

      const url = `/api/anatomy/mask?module=${moduleCode}&layer=${layer}&slice=${sliceSort}&globalSlice=${sliceSort}`;
      const img = new Image();
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
      maskCacheRef.current.set(maskKey, img);
    },
    [moduleCode, totalSlices]
  );

  // Clear cache when series or module switches
  useEffect(() => {
    imageCacheRef.current.clear();
    maskCacheRef.current.clear();
  }, [moduleCode, seriesId]);

  // Clear mask cache when active layer toggles
  useEffect(() => {
    maskCacheRef.current.clear();
  }, [activeLayerName]);

  // Track scrubbing direction (up or down)
  useEffect(() => {
    if (currentSliceSort !== prevSliceRef.current) {
      lastDirectionRef.current = currentSliceSort > prevSliceRef.current ? 1 : -1;
      prevSliceRef.current = currentSliceSort;
    }
  }, [currentSliceSort]);

  // Main Sliding Lookahead / Lookbehind Preload Effect
  useEffect(() => {
    if (!moduleCode || !seriesId || totalSlices <= 0) return;

    // 1. Immediate priority window: Current slice, then adjacent slices
    preloadSlice(currentSliceSort);
    if (activeLayerName) preloadMask(currentSliceSort, activeLayerName);

    // Directional heuristic: Bias towards direction of user scrub
    const dir = lastDirectionRef.current;
    const prioritizedSorts: number[] = [];

    // Add immediate radius
    for (let r = 1; r <= lookaroundRadius; r++) {
      const forward = currentSliceSort + r * dir;
      const backward = currentSliceSort - r * dir;
      if (forward >= 1 && forward <= totalSlices) prioritizedSorts.push(forward);
      if (backward >= 1 && backward <= totalSlices) prioritizedSorts.push(backward);
    }

    for (const sort of prioritizedSorts) {
      preloadSlice(sort);
      if (activeLayerName) preloadMask(sort, activeLayerName);
    }

    pruneCache(imageCacheRef.current, currentSliceSort);
    if (activeLayerName) pruneCache(maskCacheRef.current, currentSliceSort);

    // 2. Idle Background Fill: Preheat the rest of the series quietly
    const idleCallback =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (window as unknown as { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback
        : (cb: () => void) => setTimeout(cb, 100);

    const cancelIdle =
      typeof window !== 'undefined' && 'cancelIdleCallback' in window
        ? (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback
        : (id: number) => clearTimeout(id);

    const idleHandle = idleCallback(() => {
      for (let s = 1; s <= totalSlices; s++) {
        if (!imageCacheRef.current.has(s)) {
          preloadSlice(s);
          if (activeLayerName) preloadMask(s, activeLayerName);
        }
      }
    });

    return () => {
      cancelIdle(idleHandle as number);
    };
  }, [
    moduleCode,
    seriesId,
    currentSliceSort,
    totalSlices,
    activeLayerName,
    lookaroundRadius,
    preloadSlice,
    preloadMask,
    pruneCache,
  ]);

  const isSliceReady = useCallback((sliceSort: number) => {
    const cached = imageCacheRef.current.get(sliceSort);
    return Boolean(cached && cached.complete);
  }, []);

  return {
    isSliceReady,
    imageCache: imageCacheRef,
    maskCache: maskCacheRef,
  };
}
