'use client';

import React from 'react';
import { Atlas3DViewport } from './Atlas3DViewport';
import { SystemsTray } from './SystemsTray';
import { VitreaClippingPanel } from './VitreaClippingPanel';
import { AnatomicalInfoBox } from './AnatomicalInfoBox';
import { useAtlasStore } from '../state/atlasStore';
import { Layers, Slice, Maximize2 } from 'lucide-react';

interface AtlasContainerProps {
  className?: string;
  showControls?: boolean;
}

export const AtlasContainer: React.FC<AtlasContainerProps> = ({
  className = 'w-full h-full min-h-[600px]',
  showControls = true,
}) => {
  const { viewportMode, setViewportMode } = useAtlasStore();

  return (
    <div className={`relative overflow-hidden bg-slate-950 font-sans select-none ${className}`}>
      {/* 3D Viewport */}
      <Atlas3DViewport className="w-full h-full" />

      {/* Floating HUD Controls */}
      {showControls && (
        <>
          {/* Top-Right Mode Bar */}
          <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5 bg-slate-900/90 backdrop-blur-md p-1.5 rounded-xl border border-slate-800 shadow-xl">
            <button
              onClick={() => setViewportMode('3d')}
              className={`text-xs px-2.5 py-1 rounded-lg font-medium transition ${
                viewportMode === '3d'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              3D Atlas
            </button>
            <button
              onClick={() => setViewportMode('split')}
              className={`text-xs px-2.5 py-1 rounded-lg font-medium transition ${
                viewportMode === 'split'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Split View
            </button>
          </div>

          {/* Left HUD: Systems Tray */}
          <div className="absolute top-4 left-4 z-20">
            <SystemsTray />
          </div>

          {/* Bottom-Left HUD: Vitrea MPR Slicing Panel */}
          <div className="absolute bottom-4 left-4 z-20">
            <VitreaClippingPanel />
          </div>

          {/* Bottom-Right HUD: Anatomical InfoBox */}
          <div className="absolute bottom-4 right-4 z-20">
            <AnatomicalInfoBox />
          </div>
        </>
      )}
    </div>
  );
};
