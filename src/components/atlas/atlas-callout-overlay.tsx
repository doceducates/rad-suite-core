'use client';

// Layer 4: Atlas Callout Overlay with Active Z-Order & Zero Scout Lines (<190 lines)
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  pickTopPrioritized,
  relaxVerticalPositions,
  computeCalloutPaths,
  brightenAnatomyColor,
  type LayoutPoint,
} from '@/lib/anatomy-layout';
import { AtlasCalloutItem } from './atlas-callout-item';
import type { AnatomyAnnotationPoint, AnatomyScoutLine } from '@/types';

interface AtlasCalloutOverlayProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  imageRef: React.RefObject<HTMLImageElement | null>;
  points: AnatomyAnnotationPoint[];
  scoutLines?: AnatomyScoutLine[];
  selectedStructureId?: number | null;
  focusedStructureId?: number | null;
  onSelectStructure: (id: number | null) => void;
  language: 'en' | 'la';
  showPins: boolean;
  isQuizMode: boolean;
  quizTargetStructureId?: number | null;
  onQuizPinClick?: (id: number) => void;
  transformKey?: string;
  textSize?: 'sm' | 'md' | 'lg';
}

export function AtlasCalloutOverlay({
  containerRef,
  imageRef,
  points,
  selectedStructureId,
  focusedStructureId,
  onSelectStructure,
  language,
  showPins,
  isQuizMode,
  onQuizPinClick,
  transformKey,
  textSize = 'md',
}: AtlasCalloutOverlayProps) {
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [layoutTick, setLayoutTick] = useState(0);

  // When active structure is deselected, purge residual hover state
  useEffect(() => {
    if (selectedStructureId === null || selectedStructureId === undefined) {
      setHoveredId(null);
    }
  }, [selectedStructureId]);

  const updateDimensions = useCallback(() => {
    setLayoutTick((t) => t + 1);
  }, []);

  useEffect(() => {
    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    const ro = window.ResizeObserver ? new ResizeObserver(updateDimensions) : null;
    if (containerRef.current && ro) ro.observe(containerRef.current);
    if (imageRef.current && ro) ro.observe(imageRef.current);
    return () => {
      window.removeEventListener('resize', updateDimensions);
      ro?.disconnect();
    };
  }, [containerRef, imageRef, updateDimensions]);

  // Compute callout coordinates, leader paths, and brackets (Zero Scout Lines)
  const callouts = useMemo(() => {
    if (!containerRef.current || !imageRef.current) return [];

    const cRect = containerRef.current.getBoundingClientRect();
    const imgRect = imageRef.current.getBoundingClientRect();
    if (!imgRect.width || !imgRect.height) return [];

    const leftOff = imgRect.left - cRect.left;
    const topOff = imgRect.top - cRect.top;
    const iw = imgRect.width;
    const ih = imgRect.height;
    const cWidth = cRect.width;
    const cHeight = cRect.height;

    if (!showPins || !points.length) return [];

    // Vertical boundaries utilizing full vertical space on smaller/portrait screens
    const isNarrow = cWidth < 640;
    const topMin = isNarrow ? 20 : Math.max(32, topOff + 8);
    const bottomMax = isNarrow
      ? Math.max(cHeight - 36, topOff + ih)
      : Math.min(cHeight - 32, topOff + ih - 8);
    const availableHeight = Math.max(120, bottomMax - topMin);

    const maxPerSide = isNarrow
      ? Math.min(9, Math.max(3, Math.floor(availableHeight / 34)))
      : Math.min(13, Math.max(5, Math.floor(availableHeight / 28)));

    let leftList: LayoutPoint[] = [];
    let rightList: LayoutPoint[] = [];

    for (const pt of points) {
      const item: LayoutPoint = {
        id: pt.point_id,
        structure_id: pt.structure_id,
        filter_id: pt.filter_id,
        name_en: pt.name_en,
        name_la: pt.name_la,
        priority: pt.priority,
        px: leftOff + pt.x_norm * iw,
        py: topOff + pt.y_norm * ih,
        isLeft: pt.x_norm < 0.5,
        color: brightenAnatomyColor(pt.color),
      };
      if (item.isLeft) leftList.push(item);
      else rightList.push(item);
    }

    const sel = selectedStructureId ?? focusedStructureId;
    leftList = pickTopPrioritized(leftList, maxPerSide, sel);
    rightList = pickTopPrioritized(rightList, maxPerSide, sel);

    relaxVerticalPositions(leftList, topMin, bottomMax, isNarrow ? 32 : 28);
    relaxVerticalPositions(rightList, topMin, bottomMax, isNarrow ? 32 : 28);

    const leftMarginSpace = leftOff;
    const rightMarginSpace = cWidth - (leftOff + iw);

    const leftMarginX = isNarrow
      ? Math.max(14, Math.min(leftOff + 18, cWidth * 0.22))
      : leftMarginSpace >= 70
      ? Math.max(16, leftOff - 14)
      : Math.max(16, leftOff + 14);

    const rightMarginX = isNarrow
      ? Math.min(cWidth - 14, Math.max(leftOff + iw - 18, cWidth * 0.78))
      : rightMarginSpace >= 70
      ? Math.min(cWidth - 16, leftOff + iw + 14)
      : Math.min(cWidth - 16, leftOff + iw - 14);

    return [...leftList, ...rightList].map((item) => {
      const marginX = item.isLeft ? leftMarginX : rightMarginX;
      const paths = computeCalloutPaths(
        item,
        marginX,
        item.isLeft,
        language,
        isNarrow ? 18 : 24
      );
      return { item, paths };
    });
  }, [
    showPins,
    points,
    containerRef,
    imageRef,
    selectedStructureId,
    focusedStructureId,
    language,
    transformKey,
    layoutTick,
  ]);

  const activeStructure = selectedStructureId ?? focusedStructureId ?? hoveredId;
  const hasActiveSelection = activeStructure !== null && activeStructure !== undefined;

  // Active / Selected items rendered LAST so they always appear on top (SVG z-order)
  const sortedCallouts = useMemo(() => {
    if (!hasActiveSelection) return callouts;
    return [...callouts].sort((a, b) => {
      const aActive = a.item.structure_id === activeStructure ? 1 : 0;
      const bActive = b.item.structure_id === activeStructure ? 1 : 0;
      return aActive - bActive;
    });
  }, [callouts, activeStructure, hasActiveSelection]);

  return (
    <svg className="absolute inset-0 h-full w-full pointer-events-none select-none z-20">
      {/* Callouts with Pinpoints, Leader Lines, Brackets, and Margin Text */}
      {sortedCallouts.map(({ item, paths }) => {
        const isSelected = selectedStructureId === item.structure_id;
        const isHovered = hoveredId === item.structure_id || focusedStructureId === item.structure_id;
        const isDimmed = hasActiveSelection && !isSelected && !isHovered;

        return (
          <AtlasCalloutItem
            key={item.id}
            item={item}
            paths={paths}
            isSelected={isSelected}
            isHovered={isHovered}
            isDimmed={isDimmed}
            isQuizMode={isQuizMode}
            containerWidth={containerRef.current?.clientWidth || 360}
            textSize={textSize}
            onSelectStructure={onSelectStructure}
            onQuizPinClick={onQuizPinClick}
            onHover={setHoveredId}
          />
        );
      })}
    </svg>
  );
}
