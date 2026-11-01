'use client';

import React from 'react';

export type WorklistTabType = 'all' | 'my_cases' | 'unassigned' | 'discrepancy' | 'hmis' | 'archive';

interface WorklistTabBarProps {
  tabFilter: WorklistTabType;
  onTabChange: (tab: WorklistTabType) => void;
  myCasesCount?: number;
  unassignedCount?: number;
  hmisCount?: number;
  archiveCount?: number;
}

export function WorklistTabBar({
  tabFilter,
  onTabChange,
  myCasesCount,
  unassignedCount,
  hmisCount,
  archiveCount,
}: WorklistTabBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-outline-variant/60 pb-2">
      <button
        type="button"
        onClick={() => onTabChange('all')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'all'
            ? 'bg-primary text-white shadow-xs'
            : 'text-secondary hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <span>All Backlog</span>
      </button>

      <button
        type="button"
        onClick={() => onTabChange('my_cases')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'my_cases'
            ? 'bg-primary text-white shadow-xs'
            : 'text-secondary hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <span>⭐ My Cases</span>
        {typeof myCasesCount === 'number' && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20 text-white font-bold">
            {myCasesCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onTabChange('hmis')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'hmis'
            ? 'bg-emerald-600 text-white shadow-xs'
            : 'text-secondary hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <span>🏥 HMIS Queue</span>
        {typeof hmisCount === 'number' && (
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              tabFilter === 'hmis' ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {hmisCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onTabChange('unassigned')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'unassigned'
            ? 'bg-primary text-white shadow-xs'
            : 'text-secondary hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <span>Unassigned Pool</span>
        {typeof unassignedCount === 'number' && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-surface-container-high text-secondary font-bold">
            {unassignedCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onTabChange('discrepancy')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'discrepancy'
            ? 'bg-amber-600 text-white shadow-xs'
            : 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
        }`}
      >
        <span>⚠️ Discrepancies</span>
      </button>

      <button
        type="button"
        onClick={() => onTabChange('archive')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
          tabFilter === 'archive'
            ? 'bg-primary text-white shadow-xs'
            : 'text-secondary hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <span>📋 Archive &amp; Logbook</span>
        {typeof archiveCount === 'number' && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-surface-container-high text-secondary font-bold">
            {archiveCount}
          </span>
        )}
      </button>
    </div>
  );
}
