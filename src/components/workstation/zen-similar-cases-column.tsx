'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import {
  BookOpen,
  PanelRightClose,
  PanelRightOpen,
  Lightbulb,
} from 'lucide-react';
import { RightColTab } from '@/hooks/use-three-column-layout';
import { CaseInsightsView } from './insights/case-insights-view';
import { ZenRadiopaediaPane } from './zen-radiopaedia-pane';

export interface ZenSimilarCasesColumnProps {
  modality?: string;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  width: number;
  onInsertText?: (text: string, targetSection: 'findings' | 'impression') => void;
  isResizing?: boolean;
  activeTab?: RightColTab;
  onSelectTab?: (tab: RightColTab) => void;
  onOpenTab?: (tab: RightColTab) => void;
  // Case & Report Data for Insights
  findings?: string;
  impression?: string;
  clinicalHistory?: string;
  studyDescription?: string;
  patientAge?: string | number;
  patientGender?: string;
  studyId?: string;
  reportId?: string;
  accessionNumber?: string;
  contentJson?: any;
  patientClinicalNotes?: string;
  onUpdateContentJson?: (json: any) => void;
}

export function ZenSimilarCasesColumn({
  modality = 'CT',
  isCollapsed,
  onToggleCollapse,
  width,
  onInsertText,
  isResizing = false,
  activeTab = 'insights',
  onSelectTab,
  onOpenTab,
  findings = '',
  impression = '',
  clinicalHistory = '',
  studyDescription,
  patientAge,
  patientGender,
  studyId,
  reportId,
  accessionNumber,
  contentJson,
  patientClinicalNotes,
  onUpdateContentJson,
}: ZenSimilarCasesColumnProps) {
  const currentTab = activeTab || 'insights';

  const handleOpenSpecificTab = (tab: RightColTab) => {
    if (onOpenTab) {
      onOpenTab(tab);
    } else {
      if (onSelectTab) onSelectTab(tab);
      if (isCollapsed) onToggleCollapse();
    }
  };

  // Collapsed Rail View (48px wide with 1-click direct launchers)
  if (isCollapsed) {
    return (
      <div className="w-12 h-full bg-surface-container-low border-l border-outline-variant/50 flex flex-col items-center py-2 shrink-0 select-none transition-all duration-200">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-2 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          title="Expand Right Academic Rail"
        >
          <PanelRightOpen className="w-4 h-4 text-primary" />
        </button>

        <div className="mt-4 flex flex-col items-center gap-3">
          {/* 1-Click Launch Case Insights */}
          <button
            type="button"
            onClick={() => handleOpenSpecificTab('insights')}
            className={cn(
              'p-2 rounded-lg transition-all cursor-pointer flex flex-col items-center gap-1 group',
              currentTab === 'insights'
                ? 'bg-primary/15 text-primary shadow-xs'
                : 'text-secondary hover:text-primary hover:bg-surface-container'
            )}
            title="1-Click: Open Case Insights & Viva Briefing"
          >
            <Lightbulb className="w-4 h-4 text-amber-500 animate-pulse" />
          </button>

          {/* 1-Click Launch Radiopaedia */}
          <button
            type="button"
            onClick={() => handleOpenSpecificTab('radiopaedia')}
            className={cn(
              'p-2 rounded-lg transition-all cursor-pointer flex flex-col items-center gap-1 group',
              currentTab === 'radiopaedia'
                ? 'bg-primary/15 text-primary shadow-xs'
                : 'text-secondary hover:text-primary hover:bg-surface-container'
            )}
            title="1-Click: Open Radiopaedia Webview"
          >
            <BookOpen className="w-4 h-4" />
          </button>

          <span className="text-[10px] font-mono text-secondary rotate-90 whitespace-nowrap mt-12 tracking-wider uppercase font-semibold">
            {currentTab === 'insights' ? 'Case Insights' : 'Radiopaedia'}
          </span>
        </div>
      </div>
    );
  }

  // Expanded Responsive Dual-Tab View
  return (
    <div
      style={{ width: `${width}px` }}
      className={cn(
        'h-full bg-surface-container-low border-l border-outline-variant/50 flex flex-col shrink-0 select-none overflow-hidden relative',
        isResizing ? 'transition-none' : 'transition-[width] duration-150'
      )}
    >
      {/* Top Header with Tab Switcher */}
      <div className="h-10 px-2.5 bg-surface-container flex items-center justify-between border-b border-outline-variant/40 shrink-0">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-container-high border border-outline-variant/40">
          <button
            type="button"
            onClick={() => onSelectTab && onSelectTab('insights')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
              currentTab === 'insights'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-secondary hover:text-on-surface'
            )}
            title="Ranked differentials, viva talking points, and recommended investigations"
          >
            <Lightbulb className={cn('w-3 h-3', currentTab === 'insights' ? 'text-amber-300' : 'text-amber-500')} />
            <span>Case Insights</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab && onSelectTab('radiopaedia')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
              currentTab === 'radiopaedia'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-secondary hover:text-on-surface'
            )}
            title="Browse cases and articles on Radiopaedia"
          >
            <BookOpen className="w-3 h-3" />
            <span>Radiopaedia</span>
          </button>
        </div>

        {/* Quick Window Actions */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="p-1 rounded-md text-secondary hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            title="Collapse Right Rail"
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body Stage: Tab 1 (Case Insights & Viva) vs Tab 2 (Radiopaedia Webview) */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        {currentTab === 'insights' ? (
          <CaseInsightsView
            findings={findings}
            impression={impression}
            clinicalHistory={clinicalHistory}
            modality={modality}
            studyDescription={studyDescription}
            patientAge={patientAge}
            patientGender={patientGender}
            studyId={studyId}
            reportId={reportId}
            accessionNumber={accessionNumber}
            initialContentJson={contentJson}
            patientClinicalNotes={patientClinicalNotes}
            onInsertImpression={(html) => onInsertText?.(html, 'impression')}
            onUpdateContentJson={onUpdateContentJson}
          />
        ) : (
          <ZenRadiopaediaPane isResizing={isResizing} />
        )}
      </div>
    </div>
  );
}
