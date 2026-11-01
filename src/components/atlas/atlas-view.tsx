'use client';

// Layer 4: Atlas View Master Orchestrator (<315 lines)
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AtlasHeader } from './atlas-header';
import { AtlasModuleSelector } from './atlas-module-selector';
import { AtlasSliceViewer } from './atlas-slice-viewer';
import { AtlasStructureSidebar } from './atlas-structure-sidebar';
import { useAtlasQuiz } from '@/hooks/use-atlas-quiz';
import { notify } from '@/services/notification.service';
import { broadcastAtlasNavState } from '@/lib/atlas-nav-bus';
import type { AtlasThemeId } from '@/lib/atlas-icon-map';
import type {
  AnatomyModuleSummary,
  AnatomyModuleDetails,
  AnatomySliceAnnotations,
} from '@/types';

interface AtlasViewProps {
  initialModules: AnatomyModuleSummary[];
}

export function AtlasView({ initialModules }: AtlasViewProps) {
  const [modules] = useState<AnatomyModuleSummary[]>(initialModules);
  const [activeCode, setActiveCode] = useState<string>(
    initialModules.length > 0 ? initialModules[0].code : ''
  );
  const [moduleDetails, setModuleDetails] = useState<AnatomyModuleDetails | null>(null);
  const [activeSeriesId, setActiveSeriesId] = useState<number>(0);
  const [currentSliceIndex, setCurrentSliceIndex] = useState<number>(0);
  const [annotations, setAnnotations] = useState<AnatomySliceAnnotations>({
    points: [],
    scout_lines: [],
  });

  const [isSelectorOpen, setIsSelectorOpen] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [language, setLanguage] = useState<'en' | 'la'>('en');
  const [showPins, setShowPins] = useState(true);
  const [activeLayerName, setActiveLayerName] = useState<string | null>(null);
  const [maskOpacity, setMaskOpacity] = useState<number>(65);
  const [activeFilterIds, setActiveFilterIds] = useState<Set<number>>(new Set());
  const [focusedStructureId, setFocusedStructureId] = useState<number | null>(null);
  const [selectedStructureId, setSelectedStructureId] = useState<number | null>(null);
  const [atlasTheme, setAtlasTheme] = useState<AtlasThemeId>('clay');

  // Load persisted theme & last module
  useEffect(() => {
    try {
      const saved = localStorage.getItem('radsuite.atlas_theme') as AtlasThemeId | null;
      if (saved && ['clay', 'wax', 'kintsugi'].includes(saved)) {
        setAtlasTheme(saved);
      }
      const lastMod = localStorage.getItem('radsuite.atlas_last_module');
      if (lastMod && modules.some((m) => m.code === lastMod)) {
        setActiveCode(lastMod);
      }
    } catch {}
  }, [modules]);

  useEffect(() => {
    if (activeCode) {
      try {
        localStorage.setItem('radsuite.atlas_last_module', activeCode);
      } catch {}
    }
  }, [activeCode]);

  // Synchronize state with top workstation navbar
  useEffect(() => {
    broadcastAtlasNavState({
      activeModuleTitle: moduleDetails?.title || null,
      activeModuleCode: activeCode,
      isSelectorOpen,
      currentTheme: atlasTheme,
    });
  }, [moduleDetails, activeCode, isSelectorOpen, atlasTheme]);

  // Listen for Continue event from top header
  useEffect(() => {
    const handleContinue = () => {
      if (moduleDetails) setIsSelectorOpen(false);
    };
    window.addEventListener('radsuite:atlas-continue', handleContinue);
    return () => window.removeEventListener('radsuite:atlas-continue', handleContinue);
  }, [moduleDetails]);

  // Listen for History Back event from top DesktopHistoryControls
  useEffect(() => {
    const handleHistoryBack = (e: Event) => {
      if (!isSelectorOpen) {
        e.preventDefault();
        setIsSelectorOpen(true);
      }
    };
    window.addEventListener('radsuite:history-back', handleHistoryBack);
    return () => window.removeEventListener('radsuite:history-back', handleHistoryBack);
  }, [isSelectorOpen]);

  // Listen for Theme Change event from top WorkstationThemeDropdown
  useEffect(() => {
    const handleThemeEvent = (e: Event) => {
      const custom = e as CustomEvent<{ theme: AtlasThemeId }>;
      if (custom.detail?.theme) setAtlasTheme(custom.detail.theme);
    };
    window.addEventListener('radsuite:atlas-theme-change', handleThemeEvent);
    return () => window.removeEventListener('radsuite:atlas-theme-change', handleThemeEvent);
  }, []);

  // Load Module Details
  useEffect(() => {
    if (!activeCode) return;
    let cancelled = false;

    async function loadModule() {
      try {
        const res = await fetch(`/api/anatomy/module/${activeCode}`);
        if (!res.ok) throw new Error('Failed to load module');
        const json = await res.json();
        if (!cancelled && json.module) {
          const mod: AnatomyModuleDetails = json.module;
          setModuleDetails(mod);
          setActiveFilterIds(new Set(mod.filters.map((f) => f.id)));
          if (mod.series.length > 0) {
            setActiveSeriesId(mod.series[0].id);
            setCurrentSliceIndex(0);
          }
        }
      } catch (err) {
        console.error(err);
        notify.error('Failed to load anatomy module');
      }
    }

    loadModule();
    return () => {
      cancelled = true;
    };
  }, [activeCode]);

  const currentSeries = useMemo(() => {
    if (!moduleDetails) return null;
    return (
      moduleDetails.series.find((s) => s.id === activeSeriesId) ||
      moduleDetails.series[0] ||
      null
    );
  }, [moduleDetails, activeSeriesId]);

  // Load Slice Annotations
  useEffect(() => {
    if (!currentSeries || !currentSeries.slices[currentSliceIndex]) return;
    const sliceId = currentSeries.slices[currentSliceIndex].id;
    let cancelled = false;

    async function loadSlice() {
      try {
        const res = await fetch(`/api/anatomy/slice/${sliceId}`);
        if (!res.ok) throw new Error('Failed to load slice');
        const json = await res.json();
        if (!cancelled) {
          setAnnotations({
            points: json.points || [],
            scout_lines: json.scout_lines || [],
          });
        }
      } catch (err) {
        console.error(err);
      }
    }

    loadSlice();
    return () => {
      cancelled = true;
    };
  }, [currentSeries, currentSliceIndex]);

  // Category Filter Handlers
  const handleToggleFilter = useCallback((filterId: number) => {
    setActiveFilterIds((prev) => {
      const next = new Set(prev);
      if (next.has(filterId)) next.delete(filterId);
      else next.add(filterId);
      return next;
    });
  }, []);

  const visiblePoints = useMemo(() => {
    if (!activeFilterIds.size) return [];
    return annotations.points.filter((pt) => !pt.filter_id || activeFilterIds.has(pt.filter_id));
  }, [annotations.points, activeFilterIds]);

  // Self Quiz Hook
  const {
    isQuizMode,
    setIsQuizMode,
    quizScore,
    quizTarget,
    quizFeedback,
    selectNextQuizTarget,
    handleQuizPinClick,
  } = useAtlasQuiz(visiblePoints, currentSliceIndex);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      {!isSelectorOpen && (
        <AtlasHeader
          activeModule={moduleDetails}
          activeSeriesId={activeSeriesId}
          onSelectSeries={(id) => {
            setActiveSeriesId(id);
            setCurrentSliceIndex(0);
          }}
          isQuizMode={isQuizMode}
          onToggleQuiz={() => setIsQuizMode(!isQuizMode)}
          language={language}
          onToggleLanguage={() => setLanguage(language === 'en' ? 'la' : 'en')}
          showPins={showPins}
          onTogglePins={() => setShowPins(!showPins)}
          onChangeModuleClick={() => setIsSelectorOpen(true)}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          isSidebarOpen={isSidebarOpen}
          activePinsCount={visiblePoints.length}
        />
      )}

      {/* Main Workspace Body */}
      <div className="relative flex flex-1 overflow-hidden">
        {isSelectorOpen ? (
          <AtlasModuleSelector
            modules={modules}
            selectedCode={activeCode}
            currentTheme={atlasTheme}
            onSelectModule={(code) => {
              setActiveCode(code);
              setIsSelectorOpen(false);
            }}
          />
        ) : (
          <>
            {currentSeries ? (
              <AtlasSliceViewer
                moduleCode={activeCode}
                series={currentSeries}
                seriesList={moduleDetails?.series || []}
                onSelectSeries={(id) => {
                  setActiveSeriesId(id);
                  setCurrentSliceIndex(0);
                }}
                currentSliceIndex={currentSliceIndex}
                onSliceChange={setCurrentSliceIndex}
                annotations={{ points: visiblePoints, scout_lines: annotations.scout_lines }}
                layers={moduleDetails?.layers || []}
                activeLayerName={activeLayerName}
                onSelectLayer={setActiveLayerName}
                maskOpacity={maskOpacity}
                onMaskOpacityChange={setMaskOpacity}
                focusedStructureId={focusedStructureId}
                selectedStructureId={selectedStructureId}
                onSelectStructure={setSelectedStructureId}
                language={language}
                onToggleLanguage={() => setLanguage(language === 'en' ? 'la' : 'en')}
                showPins={showPins}
                onTogglePins={() => setShowPins(!showPins)}
                isQuizMode={isQuizMode}
                onToggleQuiz={() => setIsQuizMode(!isQuizMode)}
                quizTargetStructureId={quizTarget?.structure_id}
                onQuizPinClick={handleQuizPinClick}
                quizFeedback={quizFeedback}
                onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                Select an anatomical module to begin.
              </div>
            )}

            {isSidebarOpen && (
              <div
                onClick={() => setIsSidebarOpen(false)}
                className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
              />
            )}

            <AtlasStructureSidebar
              annotations={annotations}
              selectedStructureId={selectedStructureId}
              onSelectStructure={setSelectedStructureId}
              onHoverStructure={setFocusedStructureId}
              language={language}
              filters={moduleDetails?.filters || []}
              activeFilterIds={activeFilterIds}
              onToggleFilter={handleToggleFilter}
              onSelectAllFilters={() => moduleDetails && setActiveFilterIds(new Set(moduleDetails.filters.map((f) => f.id)))}
              onDeselectAllFilters={() => setActiveFilterIds(new Set())}
              onSoloFilter={(id) => setActiveFilterIds(new Set([id]))}
              layers={moduleDetails?.layers || []}
              activeLayerName={activeLayerName}
              onSelectLayer={setActiveLayerName}
              maskOpacity={maskOpacity}
              onMaskOpacityChange={setMaskOpacity}
              isQuizMode={isQuizMode}
              quizTarget={quizTarget}
              quizScore={quizScore}
              onNextQuizQuestion={selectNextQuizTarget}
              modules={modules}
              activeModuleCode={activeCode}
              onSelectModule={(code) => {
                setActiveCode(code);
              }}
              currentTheme={atlasTheme}
              isOpen={isSidebarOpen}
              onClose={() => setIsSidebarOpen(false)}
            />
          </>
        )}
      </div>
    </div>
  );
}
