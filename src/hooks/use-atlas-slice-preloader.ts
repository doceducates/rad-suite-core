'use client';

// Layer 4: Atlas Bounded Slice Preloader & Ring Buffer (<180 lines)
import { useEffect, useRef, useCallback } from 'react';
import { getAtlasMaxCacheCapacity, isAtlasDataSaverEnabled } from '@/lib/atlas-cache';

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
  lookaroundRadius = 3,
}: UseAtlasSlicePreloaderOptions) {
  const imageCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const maskCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const lastDirectionRef = useRef<number>(1);
  const prevSliceRef = useRef<number>(currentSliceSort);

  // Evict slices furthest from current index to keep RAM lightweight
  const pruneCache = useCallback((cache: Map<number, HTMLImageElement>, current: number) => {
    const maxCapacity = getAtlasMaxCacheCapacity();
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

  // Preload a single slice with off-thread decoding — uses standard browser HTTP disk cache
  const preloadSlice = useCallback(
    (sliceSort: number) => {
      if (!moduleCode || !seriesId || sliceSort < 1 || sliceSort > totalSlices) return;
      if (imageCacheRef.current.has(sliceSort)) return;

      const url = `/api/anatomy/image?module=${moduleCode}&series=${seriesId}&slice=${sliceSort}`;
      const img = new Image();
      // Set low priority so current on-screen slice always has network bandwidth priority
      if ('fetchPriority' in img) {
        (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'low';
      }
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }

      imageCacheRef.current.set(sliceSort, img);
    },
    [moduleCode, seriesId, totalSlices]
  );

  // Preload a single mask layer
  const preloadMask = useCallback(
    (sliceSort: number, layer: string) => {
      if (!moduleCode || !layer || sliceSort < 1 || sliceSort > totalSlices) return;
      if (maskCacheRef.current.has(sliceSort)) return;

      const url = `/api/anatomy/mask?module=${moduleCode}&layer=${layer}&slice=${sliceSort}&globalSlice=${sliceSort}`;
      const img = new Image();
      if ('fetchPriority' in img) {
        (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'low';
      }
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
      maskCacheRef.current.set(sliceSort, img);
    },
    [moduleCode, totalSlices]
  );

  // Clear memory cache when series or module switches
  useEffect(() => {
    imageCacheRef.current.clear();
    maskCacheRef.current.clear();
  }, [moduleCode, seriesId]);

  // Clear mask cache when active layer toggles
  useEffect(() => {
    maskCacheRef.current.clear();
  }, [activeLayerName]);

  // Track velocity and scrubbing direction (forward vs backward)
  useEffect(() => {
    if (currentSliceSort !== prevSliceRef.current) {
      lastDirectionRef.current = currentSliceSort >= prevSliceRef.current ? 1 : -1;
      prevSliceRef.current = currentSliceSort;
    }
  }, [currentSliceSort]);

  // Bounded sliding lookahead: only fetch immediate neighbors (3 forward, 1 backward)
  // This prevents network pipeline choking and guarantees 100% bandwidth for the active slice
  useEffect(() => {
    if (!moduleCode || !seriesId || totalSlices <= 0) return;

    const isDataSaver = isAtlasDataSaverEnabled();
    const dir = lastDirectionRef.current;
    const forwardCount = isDataSaver ? 1 : Math.min(4, Math.max(2, lookaroundRadius));
    const backwardCount = isDataSaver ? 1 : 1;

    const targets: number[] = [];

    // Prioritize immediate forward direction
    for (let f = 1; f <= forwardCount; f++) {
      const target = currentSliceSort + f * dir;
      if (target >= 1 && target <= totalSlices) targets.push(target);
    }
    // Trailing lookbehind buffer for smooth reverse scrubs
    for (let b = 1; b <= backwardCount; b++) {
      const target = currentSliceSort - b * dir;
      if (target >= 1 && target <= totalSlices) targets.push(target);
    }

    for (const sort of targets) {
      preloadSlice(sort);
      if (activeLayerName) preloadMask(sort, activeLayerName);
    }

    pruneCache(imageCacheRef.current, currentSliceSort);
    if (activeLayerName) pruneCache(maskCacheRef.current, currentSliceSort);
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
