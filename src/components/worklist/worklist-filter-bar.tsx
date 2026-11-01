'use client';

import React, { useState } from 'react';
import { Search, RotateCcw, SlidersHorizontal, X, Zap, Plus, RefreshCw, Image as ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WorklistAdvancedDrawer, type AdvancedFilterValues } from './worklist-advanced-drawer';
import { WorklistTabBar, type WorklistTabType } from './worklist-tab-bar';
import { DateRangeDropdown } from '@/components/ui/date-range-dropdown';
import { WorklistRegionDropdown } from './worklist-region-dropdown';
import { WorklistDeptDropdown } from './worklist-dept-dropdown';
import { WorklistStatusDropdown } from './worklist-status-dropdown';
import { WorklistModalityDropdown } from './worklist-modality-dropdown';

interface WorklistFilterBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusChange: (status: string) => void;
  modalityFilter: string;
  onModalityChange: (modality: string) => void;
  priorityFilter: string;
  onPriorityChange: (priority: string) => void;
  advancedFilters: AdvancedFilterValues;
  onAdvancedChange: (patch: Partial<AdvancedFilterValues>) => void;
  onReset: () => void;
  onOpenManualCaseModal?: () => void;
  tabFilter?: WorklistTabType;
  onTabChange?: (tab: WorklistTabType) => void;
  departmentFilter?: string;
  onDepartmentChange?: (dept: 'all' | 'er' | 'opd' | 'ward') => void;
  myCasesCount?: number;
  unassignedCount?: number;
  hmisCount?: number;
  loading?: boolean;
  syncingHmis?: boolean;
  onSyncHmis?: () => void;
  showFilmCharges?: boolean;
  onToggleShowFilmCharges?: (show: boolean) => void;
  filmChargesHiddenCount?: number;
}

export function WorklistFilterBar({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusChange,
  modalityFilter,
  onModalityChange,
  priorityFilter,
  onPriorityChange,
  advancedFilters,
  onAdvancedChange,
  onReset,
  onOpenManualCaseModal,
  tabFilter = 'all',
  onTabChange,
  departmentFilter = 'all',
  onDepartmentChange,
  myCasesCount,
  unassignedCount,
  hmisCount,
  loading,
  syncingHmis,
  onSyncHmis,
  showFilmCharges,
  onToggleShowFilmCharges,
  filmChargesHiddenCount = 0,
}: WorklistFilterBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Compute number of active drawer filters
  let activeAdvCount = 0;
  if (advancedFilters.gender !== 'all') activeAdvCount++;
  if (advancedFilters.source !== 'all') activeAdvCount++;
  if (advancedFilters.sortBy !== 'date_desc') activeAdvCount++;
  if (advancedFilters.criticalOnly) activeAdvCount++;

  const isStatActive = priorityFilter === 'stat';

  return (
    <div className="space-y-2 text-xs font-sans">
      {/* Category Tabs */}
      {onTabChange && (
        <WorklistTabBar
          tabFilter={tabFilter}
          onTabChange={onTabChange}
          myCasesCount={myCasesCount}
          unassignedCount={unassignedCount}
          hmisCount={hmisCount}
        />
      )}

      {/* Ultra-Compact Single-Bar Diagnostic Cockpit */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card p-2.5 rounded-xl border border-outline-variant/60 shadow-xs">
        {/* Core Filter Pipeline */}
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {/* 1. Quick Search */}
          <div className="relative min-w-[180px] max-w-xs flex-1 sm:flex-initial">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-secondary" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search patient, MRN, accession..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface text-xs focus:ring-1 focus:ring-primary focus:outline-none placeholder:text-secondary shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-2.5 text-secondary hover:text-on-surface cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 2. Modality Dropdown */}
          <WorklistModalityDropdown
            value={modalityFilter}
            onChange={onModalityChange}
          />

          {/* 3. Anatomical Region Dropdown */}
          <WorklistRegionDropdown
            value={advancedFilters.bodyPart || 'all'}
            onChange={(part) => onAdvancedChange({ bodyPart: part })}
          />

          {/* 4. Canonical Date Range Dropdown */}
          <DateRangeDropdown
            value={advancedFilters.dateRange || 'shift'}
            customFrom={advancedFilters.dateFrom}
            customTo={advancedFilters.dateTo}
            presets={[
              { id: 'shift', label: 'Last 48 Hours (Shift)', shortLabel: '48h Shift' },
              { id: 'today', label: 'Today Only', shortLabel: 'Today' },
              { id: 'yesterday', label: 'Yesterday', shortLabel: 'Yesterday' },
              { id: 'week', label: 'Past 7 Days', shortLabel: '7d' },
              { id: 'month', label: 'Past 30 Days', shortLabel: '30d' },
              { id: 'all', label: 'All Historical Dates', shortLabel: 'All Time' },
            ]}
            onChange={(preset, from, to) => {
              onAdvancedChange({
                dateRange: preset,
                dateFrom: from || '',
                dateTo: to || '',
              });
            }}
          />

          {/* 5. Workflow Status Dropdown */}
          <WorklistStatusDropdown
            value={statusFilter}
            onChange={onStatusChange}
          />

          {/* 6. Department Dropdown */}
          {onDepartmentChange && (
            <WorklistDeptDropdown
              value={departmentFilter || 'all'}
              onChange={onDepartmentChange}
            />
          )}

          {/* 7. STAT Emergency Toggle */}
          <button
            type="button"
            onClick={() => onPriorityChange(isStatActive ? 'all' : 'stat')}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer shadow-2xs select-none ${
              isStatActive
                ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/50 ring-1 ring-rose-500/50'
                : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-surface-container'
            }`}
            title="Show emergency STAT cases only"
          >
            <Zap className={`w-3.5 h-3.5 ${isStatActive ? 'animate-pulse text-rose-500 fill-rose-500' : ''}`} />
            <span>STAT</span>
          </button>

          {/* 8. Images Ready Toggle */}
          <button
            type="button"
            onClick={() => onAdvancedChange({ imagesReadyOnly: !advancedFilters.imagesReadyOnly })}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer shadow-2xs select-none ${
              advancedFilters.imagesReadyOnly
                ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 ring-1 ring-emerald-500/50'
                : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-surface-container'
            }`}
            title="Filter cases with downloaded DICOM images"
          >
            <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">Images</span>
          </button>

          {/* 9. Billing / Film Charges Toggle */}
          {(filmChargesHiddenCount > 0 || showFilmCharges) && onToggleShowFilmCharges && (
            <button
              type="button"
              onClick={() => onToggleShowFilmCharges(!showFilmCharges)}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer shadow-2xs select-none ${
                showFilmCharges
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/40 ring-1 ring-amber-500/40'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-surface-container'
              }`}
              title={showFilmCharges ? 'Hide billing orders' : `Show ${filmChargesHiddenCount} hidden billing items`}
            >
              <span>🧾</span>
              <span className="hidden sm:inline">{showFilmCharges ? 'Hide Bill' : `Bill (${filmChargesHiddenCount})`}</span>
            </button>
          )}

          {/* 10. Advanced Filters Drawer Trigger */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDrawerOpen(!drawerOpen)}
            className={`h-8 gap-1.5 text-xs border-border cursor-pointer shadow-2xs ${
              drawerOpen || activeAdvCount > 0
                ? 'border-primary text-primary bg-primary/10 font-semibold'
                : 'text-muted-foreground hover:text-foreground hover:bg-surface-container'
            }`}
            title="Additional sorting, demographics, and critical finding filters"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">More</span>
            {activeAdvCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-primary text-on-primary text-[10px] flex items-center justify-center font-bold">
                {activeAdvCount}
              </span>
            )}
          </Button>
        </div>

        {/* Right Action Cluster */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {/* Sync HMIS Button */}
          {onSyncHmis && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSyncHmis()}
              disabled={syncingHmis || loading}
              title="Sync latest cases from Punjab HMIS"
              className="h-8 gap-1.5 text-xs px-2.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer shadow-2xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingHmis ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncingHmis ? 'Syncing...' : 'Sync HMIS'}</span>
            </Button>
          )}

          {/* Create Manual Case Button */}
          {onOpenManualCaseModal && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => onOpenManualCaseModal()}
              title="Create Standalone Case without PACS"
              className="h-8 gap-1.5 text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Manual Report</span>
            </Button>
          )}

          {/* Reset All Filters Button */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => onReset()}
            disabled={loading}
            title="Reset All Filters to Default"
            className="h-8 px-2 border-border text-muted-foreground hover:text-foreground hover:bg-surface-container cursor-pointer shadow-2xs"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Streamlined Secondary Drawer (Demographics, Source, Sort, Critical) */}
      <WorklistAdvancedDrawer
        filters={advancedFilters}
        onChange={onAdvancedChange}
        isOpen={drawerOpen}
      />
    </div>
  );
}
