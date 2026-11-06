'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AtlasScene } from '../core/3d/AtlasScene';
import { AnatomyNodeManager } from '../core/3d/AnatomyNodeManager';
import { AnatomyModelLoader } from '../core/3d/AnatomyModelLoader';
import { useAtlasStore } from '../state/atlasStore';
import { AtlasNavBus } from '../vitrea/AtlasNavBus';
import { Loader2, Layers } from 'lucide-react';

interface Atlas3DViewportProps {
  className?: string;
  activeCategory?: string;
  onStructureClick?: (id: string) => void;
}

export const Atlas3DViewport: React.FC<Atlas3DViewportProps> = ({
  className = 'w-full h-full',
  activeCategory = 'skull_head',
  onStructureClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<AtlasScene | null>(null);
  const nodeMgrRef = useRef<AnatomyNodeManager | null>(null);
  const [loadStatus, setLoadStatus] = useState<{ loaded: number; total: number } | null>(null);

  const {
    visibleSystems,
    systemOpacities,
    hiddenStructureIds,
    isolatedStructureId,
    selectedStructureId,
    hoveredStructureId,
    clippingPlane,
    selectStructure,
    hoverStructure,
  } = useAtlasStore();

  // Initialize Three.js Scene and Load Real 3D Anatomical Meshes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const atlasScene = new AtlasScene({ canvas });
    const nodeManager = new AnatomyNodeManager(atlasScene.scene);
    const modelLoader = new AnatomyModelLoader();

    sceneRef.current = atlasScene;
    nodeMgrRef.current = nodeManager;

    // Load Real Anatomical 3D Models
    setLoadStatus({ loaded: 0, total: 1 });
    modelLoader
      .loadCategoryModels(
        activeCategory,
        nodeManager,
        atlasScene.clippingManager,
        (loaded, total) => setLoadStatus({ loaded, total })
      )
      .then((count) => {
        setLoadStatus(null);
        if (count > 0) {
          atlasScene.fitCameraToObject(nodeManager.getRootGroup());
        }
      })
      .catch((err) => {
        console.error('Failed to load 3D anatomical models:', err);
        setLoadStatus(null);
      });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        atlasScene.handleResize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      nodeManager.dispose(atlasScene.scene);
      atlasScene.dispose();
      sceneRef.current = null;
      nodeMgrRef.current = null;
    };
  }, [activeCategory]);

  // Update visibility & opacities
  useEffect(() => {
    nodeMgrRef.current?.updateVisibility(
      visibleSystems,
      hiddenStructureIds,
      isolatedStructureId,
      systemOpacities
    );
  }, [visibleSystems, hiddenStructureIds, isolatedStructureId, systemOpacities]);

  // Update highlights
  useEffect(() => {
    nodeMgrRef.current?.highlightStructure(selectedStructureId, hoveredStructureId);
  }, [selectedStructureId, hoveredStructureId]);

  // Update clipping planes
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.clippingManager.updateFromConfig(clippingPlane, sceneRef.current.scene);
    }
  }, [clippingPlane]);

  // Pointer interactions
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !sceneRef.current || !nodeMgrRef.current) return;
    const hitId = nodeMgrRef.current.raycast(
      e.nativeEvent,
      sceneRef.current.camera,
      canvasRef.current
    );
    selectStructure(hitId);
    if (hitId) {
      onStructureClick?.(hitId);
      AtlasNavBus.emitStructureSelect({
        structureId: hitId,
        name: hitId.replace(/_/g, ' '),
        source: 'atlas_3d',
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !sceneRef.current || !nodeMgrRef.current) return;
    const hitId = nodeMgrRef.current.raycast(
      e.nativeEvent,
      sceneRef.current.camera,
      canvasRef.current
    );
    hoverStructure(hitId);
  };

  return (
    <div className={`relative ${className}`}>
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing outline-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
      />

      {/* Loading Overlay */}
      {loadStatus && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 border border-cyan-500/40 text-cyan-300 px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2.5 backdrop-blur-md text-xs font-mono">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>
            Streaming 3D Anatomy Meshes ({loadStatus.loaded} / {loadStatus.total})...
          </span>
        </div>
      )}
    </div>
  );
};
