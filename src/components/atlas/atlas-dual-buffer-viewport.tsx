'use client';

// Layer 4: Atlas Dual-Buffer Zero-Flicker Viewport (<130 lines)
import React, { useState, useEffect, useRef } from 'react';

interface AtlasDualBufferViewportProps {
  imageRef: React.RefObject<HTMLImageElement | null>;
  targetSrc: string;
  sliceSort: number;
  maskUrl: string | null;
  maskOpacity: number;
  maskError: boolean;
  onMaskError: () => void;
  onMaskLoad: () => void;
  pan: { x: number; y: number };
  zoom: number;
}

export function AtlasDualBufferViewport({
  imageRef,
  targetSrc,
  sliceSort,
  maskUrl,
  maskOpacity,
  maskError,
  onMaskError,
  onMaskLoad,
  pan,
  zoom,
}: AtlasDualBufferViewportProps) {
  // displayedSrc is the currently verified loaded frame
  const [displayedSrc, setDisplayedSrc] = useState<string>(targetSrc);
  const pendingImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (targetSrc === displayedSrc) return;

    // Fast-path: Create offscreen probe to test if image is already cached in memory
    const probe = new Image();
    probe.src = targetSrc;

    if (probe.complete && probe.naturalWidth > 0) {
      // Instant switch: image is already in memory cache
      setDisplayedSrc(targetSrc);
      return;
    }

    // Double-buffer path: decode off-thread before swapping so previous frame never flashes
    let cancelled = false;
    pendingImgRef.current = probe;

    if (typeof probe.decode === 'function') {
      probe
        .decode()
        .then(() => {
          if (!cancelled) setDisplayedSrc(targetSrc);
        })
        .catch(() => {
          // If decode fails or is interrupted, fallback to onload
          if (!cancelled) setDisplayedSrc(targetSrc);
        });
    } else {
      probe.onload = () => {
        if (!cancelled) setDisplayedSrc(targetSrc);
      };
      probe.onerror = () => {
        if (!cancelled) setDisplayedSrc(targetSrc);
      };
    }

    return () => {
      cancelled = true;
      if (pendingImgRef.current) {
        pendingImgRef.current.onload = null;
        pendingImgRef.current.onerror = null;
      }
    };
  }, [targetSrc, displayedSrc]);

  return (
    <div
      className="relative flex items-center justify-center pointer-events-none will-change-transform"
      style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: 'center center',
      }}
    >
      {/* Primary Verified Slice Frame (never goes blank) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imageRef}
        src={displayedSrc}
        alt={`Cross-section slice ${sliceSort}`}
        className="max-h-[calc(100vh-140px)] sm:max-h-[calc(100vh-120px)] max-w-[calc(100%-80px)] sm:max-w-[calc(100%-140px)] md:max-w-[calc(100%-200px)] w-auto object-contain pointer-events-none transition-none"
      />

      {/* Layer Mask Overlay */}
      {maskUrl && !maskError && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={maskUrl}
          alt="Layer mask"
          onError={onMaskError}
          onLoad={onMaskLoad}
          style={{ opacity: maskOpacity / 100 }}
          className="absolute inset-0 h-full w-full object-contain pointer-events-none mix-blend-screen transition-opacity duration-150"
        />
      )}
    </div>
  );
}
