'use client';

// Layer 4: Atlas Slice Preloader & Ring Buffer (<230 lines)
import { useEffect, useRef, useCallback } from 'react';
import {
  cacheAtlasAsset,
  isAtlasDataSaverEnabled,
  getAtlasMaxCacheCapacity,
} from '@/lib/atlas-cache';

interface UseAtlasSlicePreloaderOptions {
  moduleCode: string;
  seriesId: number;
  currentSliceSort: number;
  totalSlices: number;
  activeLayerName?: string | null;
  lookaroundRadius?: number;
  siblingSeriesIds?: number[];
}

export function useAtlasSlicePreloader({
  moduleCode,
  seriesId,
  currentSliceSort,
  totalSlices,
  activeLayerName,
  lookaroundRadius = 6,
  siblingSeriesIds = [],
}: UseAtlasSlicePreloaderOptions) {
  const imageCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const maskCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const lastDirectionRef = useRef<number>(1);
  const prevSliceRef = useRef<number>(currentSliceSort);
  const lastChangeTimeRef = useRef<number>(Date.now());
  const isHighVelocityRef = useRef<boolean>(false);

  // Evict slices furthest from current index when cache exceeds limit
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

  // Preload a single slice image with off-thread decoding & persistent cache
  const preloadSlice = useCallback(
    (sliceSort: number, targetSeriesId = seriesId) => {
      if (!moduleCode || !targetSeriesId || sliceSort < 1) return;
      if (targetSeriesId === seriesId && imageCacheRef.current.has(sliceSort)) return;

      const url = `/api/anatomy/image?module=${moduleCode}&series=${targetSeriesId}&slice=${sliceSort}`;
      const img = new Image();
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }

      if (targetSeriesId === seriesId) {
        imageCacheRef.current.set(sliceSort, img);
      }

      // Background persistent storage write (non-blocking)
      cacheAtlasAsset(url).catch(() => {});
    },
    [moduleCode, seriesId]
  );

  // Preload a single mask layer image with off-thread decoding & persistent cache
  const preloadMask = useCallback(
    (sliceSort: number, layer: string) => {
      if (!moduleCode || !layer || sliceSort < 1 || sliceSort > totalSlices) return;
      if (maskCacheRef.current.has(sliceSort)) return;

      const url = `/api/anatomy/mask?module=${moduleCode}&layer=${layer}&slice=${sliceSort}&globalSlice=${sliceSort}`;
      const img = new Image();
      img.src = url;

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
      maskCacheRef.current.set(sliceSort, img);
      cacheAtlasAsset(url).catch(() => {});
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

  // Track velocity and scrubbing direction (forward vs backward)
  useEffect(() => {
    if (currentSliceSort !== prevSliceRef.current) {
      const now = Date.now();
      const timeDelta = Math.max(1, now - lastChangeTimeRef.current);
      const sliceDelta = Math.abs(currentSliceSort - prevSliceRef.current);
      // High velocity if scrubbing > 8 slices per second
      isHighVelocityRef.current = (sliceDelta / timeDelta) * 1000 > 8;
      lastDirectionRef.current = currentSliceSort > prevSliceRef.current ? 1 : -1;
      prevSliceRef.current = currentSliceSort;
      lastChangeTimeRef.current = now;
    }
  }, [currentSliceSort]);

  // Main Sliding Direction-Aware Lookahead Effect
  useEffect(() => {
    if (!moduleCode || !seriesId || totalSlices <= 0) return;

    // 1. Immediate priority window: Current slice & mask
    preloadSlice(currentSliceSort);
    if (activeLayerName) preloadMask(currentSliceSort, activeLayerName);

    const isDataSaver = isAtlasDataSaverEnabled();
    const dir = lastDirectionRef.current;
    const isFast = isHighVelocityRef.current;

    // Velocity & Data-Saver Lookahead Bounds
    const forwardCount = isDataSaver ? 3 : isFast ? 14 : lookaroundRadius;
    const backwardCount = isDataSaver ? 2 : isFast ? 3 : Math.min(4, lookaroundRadius);

    const prioritizedSorts: number[] = [];

    // Prioritize slices in direction of motion
    for (let f = 1; f <= forwardCount; f++) {
      const target = currentSliceSort + f * dir;
      if (target >= 1 && target <= totalSlices) prioritizedSorts.push(target);
    }
    // Trailing lookbehind buffer for smooth reverse scrubs
    for (let b = 1; b <= backwardCount; b++) {
      const target = currentSliceSort - b * dir;
      if (target >= 1 && target <= totalSlices) prioritizedSorts.push(target);
    }

    for (const sort of prioritizedSorts) {
      preloadSlice(sort);
      if (activeLayerName) preloadMask(sort, activeLayerName);
    }

    pruneCache(imageCacheRef.current, currentSliceSort);
    if (activeLayerName) pruneCache(maskCacheRef.current, currentSliceSort);

    // 2. Idle Background Fill: Preheat remaining slices & sibling scout planes
    if (isDataSaver) return;

    const idleCallback =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (window as unknown as { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback
        : (cb: () => void) => setTimeout(cb, 120);

    const cancelIdle =
      typeof window !== 'undefined' && 'cancelIdleCallback' in window
        ? (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback
        : (id: number) => clearTimeout(id);

    const idleHandle = idleCallback(() => {
      // Preheat rest of active series
      for (let s = 1; s <= totalSlices; s++) {
        if (!imageCacheRef.current.has(s)) {
          preloadSlice(s);
          if (activeLayerName) preloadMask(s, activeLayerName);
        }
      }
      // Preheat slice 1 of sibling orthogonal planes for 0ms series switching
      for (const sibId of siblingSeriesIds) {
        if (sibId !== seriesId) {
          preloadSlice(1, sibId);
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
    siblingSeriesIds,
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
