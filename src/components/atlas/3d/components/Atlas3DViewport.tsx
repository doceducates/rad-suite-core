'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { AtlasScene } from '../core/3d/AtlasScene';
import { AnatomyNodeManager } from '../core/3d/AnatomyNodeManager';
import { useAtlasStore } from '../state/atlasStore';
import { AtlasNavBus } from '../vitrea/AtlasNavBus';
import { AnatomicalDictionary } from '../data/dictionary';
import { ANATOMICAL_SYSTEMS } from '../data/systems';

interface Atlas3DViewportProps {
  className?: string;
  onStructureClick?: (id: string) => void;
}

export const Atlas3DViewport: React.FC<Atlas3DViewportProps> = ({
  className = 'w-full h-full',
  onStructureClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<AtlasScene | null>(null);
  const nodeMgrRef = useRef<AnatomyNodeManager | null>(null);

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

  // Initialize Three.js Scene
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const atlasScene = new AtlasScene({ canvas });
    const nodeManager = new AnatomyNodeManager(atlasScene.scene);
    sceneRef.current = atlasScene;
    nodeMgrRef.current = nodeManager;

    // Load representative anatomical system geometries
    AnatomicalDictionary.initialize();
    const sampleStructures = AnatomicalDictionary.getAll().slice(0, 150);

    sampleStructures.forEach((struct, idx) => {
      const radius = 25 + (idx % 5) * 6;
      const geometry = new THREE.CylinderGeometry(radius * 0.8, radius, 120, 16);
      const sysMeta = ANATOMICAL_SYSTEMS[struct.system];
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(sysMeta.colorHex),
        roughness: 0.4,
        metalness: 0.15,
      });

      const mesh = nodeManager.registerStructureMesh(
        struct,
        geometry,
        material,
        atlasScene.clippingManager
      );

      // Distribute meshes along anatomical human proportions
      const yOffset = 400 - (idx * 6) % 900;
      const xOffset = ((idx * 37) % 300) - 150;
      const zOffset = ((idx * 23) % 180) - 90;
      mesh.position.set(xOffset, yOffset, zOffset);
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
  }, []);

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
      const struct = AnatomicalDictionary.getById(hitId);
      if (struct) {
        AtlasNavBus.emitStructureSelect({
          structureId: hitId,
          name: struct.name,
          source: 'atlas_3d',
        });
      }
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
    </div>
  );
};
