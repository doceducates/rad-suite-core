'use client';

import { useRef, useCallback } from 'react';
import type { DicomTool } from '@/components/dicom/dicom-toolbar';
import type { MobileTouchMode } from '@/types/viewport';

interface UseDicomTouchOptions {
  resetViewport: () => void;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  setPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  setWw: React.Dispatch<React.SetStateAction<number>>;
  setWc: React.Dispatch<React.SetStateAction<number>>;
  changeSliceByUser: (val: number | ((prev: number) => number)) => void;
  isSpacePressed: boolean;
  containerRef?: React.RefObject<HTMLElement | null>;
  touchMode?: MobileTouchMode;
}

export function useDicomTouch({
  resetViewport,
  setZoom,
  setPan,
  setWw,
  setWc,
  changeSliceByUser,
  isSpacePressed,
  containerRef,
  touchMode = 'scrub',
}: UseDicomTouchOptions) {
  const pinchDist = useRef<number | null>(null);
  const pinchMidpoint = useRef<{ x: number; y: number } | null>(null);
  const lastPos = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTap = useRef<number>(0);
  const lastTapPos = useRef<{ x: number; y: number } | null>(null);
  const sliceAccumulator = useRef<number>(0);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const now = Date.now();
      if (e.touches.length === 2) {
        // Multi-touch initialization (2-finger zoom/pan)
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dx = t0.clientX - t1.clientX;
        const dy = t0.clientY - t1.clientY;
        pinchDist.current = Math.hypot(dx, dy);
        pinchMidpoint.current = {
          x: (t0.clientX + t1.clientX) / 2,
          y: (t0.clientY + t1.clientY) / 2,
        };
        lastPos.current = null;
      } else if (e.touches.length === 1) {
        // Single-touch initialization & double-tap check
        const t = e.touches[0];
        const prevTapPos = lastTapPos.current;
        const distFromLastTap = prevTapPos
          ? Math.hypot(t.clientX - prevTapPos.x, t.clientY - prevTapPos.y)
          : 999;

        if (now - lastTap.current < 350 && distFromLastTap < 35) {
          resetViewport();
          lastTap.current = 0;
          lastTapPos.current = null;
        } else {
          lastTap.current = now;
          lastTapPos.current = { x: t.clientX, y: t.clientY };
        }

        lastPos.current = { x: t.clientX, y: t.clientY, time: now };
        sliceAccumulator.current = 0;
        pinchDist.current = null;
        pinchMidpoint.current = null;
      }
    },
    [resetViewport]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent, activeTool: DicomTool) => {
      // 1. Two-Finger Focal Pinch-to-Zoom & Two-Finger Pan (ALWAYS active)
      if (e.touches.length === 2 && pinchDist.current && pinchMidpoint.current) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dx = t0.clientX - t1.clientX;
        const dy = t0.clientY - t1.clientY;
        const newDist = Math.hypot(dx, dy);
        const newMidpoint = {
          x: (t0.clientX + t1.clientX) / 2,
          y: (t0.clientY + t1.clientY) / 2,
        };

        const panDx = newMidpoint.x - pinchMidpoint.current.x;
        const panDy = newMidpoint.y - pinchMidpoint.current.y;
        const ratio = newDist / pinchDist.current;

        setZoom((prevZoom) => {
          const nextZoom = Math.max(0.2, Math.min(10.0, Number((prevZoom * ratio).toFixed(3))));
          if (containerRef?.current && nextZoom !== prevZoom) {
            const rect = containerRef.current.getBoundingClientRect();
            const focalX = newMidpoint.x - (rect.left + rect.width / 2);
            const focalY = newMidpoint.y - (rect.top + rect.height / 2);
            const zoomRatio = nextZoom / prevZoom;

            setPan((p) => ({
              x: Number((focalX - (focalX - (p.x + panDx)) * zoomRatio).toFixed(1)),
              y: Number((focalY - (focalY - (p.y + panDy)) * zoomRatio).toFixed(1)),
            }));
          } else {
            setPan((p) => ({ x: p.x + panDx, y: p.y + panDy }));
          }
          return nextZoom;
        });

        pinchDist.current = newDist;
        pinchMidpoint.current = newMidpoint;
        return;
      }

      // 2. Single-Finger Drag & Actions
      if (e.touches.length === 1 && lastPos.current) {
        const t = e.touches[0];
        const now = Date.now();
        const dx = t.clientX - lastPos.current.x;
        const dy = t.clientY - lastPos.current.y;
        const dt = Math.max(1, now - lastPos.current.time);
        lastPos.current = { x: t.clientX, y: t.clientY, time: now };

        // Explicit tool overrides
        if (isSpacePressed || activeTool === 'pan') {
          setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
          return;
        }
        if (activeTool === 'zoom') {
          const factor = Math.exp(-dy * 0.008);
          setZoom((z) => Math.max(0.2, Math.min(10.0, Number((z * factor).toFixed(3)))));
          return;
        }

        // Window/Level mode (either active tool is 'wl' or touchMode is 'wl')
        if (activeTool === 'wl' || touchMode === 'wl') {
          setWw((w) => {
            const sens = Math.max(1, Math.round(w * 0.006));
            return Math.max(1, w + dx * sens);
          });
          setWc((c) => {
            const sens = Math.max(1, Math.round(Math.abs(c || 100) * 0.006));
            return c - dy * sens;
          });
          return;
        }

        // Default: Velocity-aware slice scrubbing
        if (touchMode === 'scrub' || !activeTool || activeTool === 'roi') {
          sliceAccumulator.current += dy;
          // Calculate velocity (px / ms)
          const velocity = Math.abs(dy / dt);
          // Scale threshold: slow drag has fine threshold (12px), fast flick accelerates
          const threshold = velocity > 1.2 ? 6 : velocity > 0.6 ? 9 : 12;

          if (Math.abs(sliceAccumulator.current) >= threshold) {
            const rawSteps = Math.trunc(sliceAccumulator.current / threshold);
            sliceAccumulator.current -= rawSteps * threshold;
            // Cap steps per event to avoid runaway skips while preserving fluid speed
            const steps = Math.max(-6, Math.min(6, rawSteps));
            changeSliceByUser((s) => s + steps);
          }
        }
      }
    },
    [changeSliceByUser, containerRef, isSpacePressed, setPan, setWc, setWw, setZoom, touchMode]
  );

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      // Transition from 2-finger to 1-finger
      const t = e.touches[0];
      lastPos.current = { x: t.clientX, y: t.clientY, time: Date.now() };
      pinchDist.current = null;
      pinchMidpoint.current = null;
      sliceAccumulator.current = 0;
    } else if (e.touches.length === 0) {
      pinchDist.current = null;
      pinchMidpoint.current = null;
      lastPos.current = null;
      sliceAccumulator.current = 0;
    }
  }, []);

  return { handleTouchStart, handleTouchMove, handleTouchEnd };
}

