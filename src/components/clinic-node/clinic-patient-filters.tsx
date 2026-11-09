'use client';

import React from 'react';
import { Search, RefreshCw, UploadCloud, DownloadCloud, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ClinicPatientFiltersProps {
  search: string;
  setSearch: (val: string) => void;
  modality: string;
  setModality: (val: string) => void;
  datePreset: 'today' | 'yesterday' | '48h' | '7d' | 'all';
  setDatePreset: (val: 'today' | 'yesterday' | '48h' | '7d' | 'all') => void;
  stageFilter: 'all' | 'sandbox' | 's3' | 'pacs';
  setStageFilter: (val: 'all' | 'sandbox' | 's3' | 'pacs') => void;
  pullAccInput: string;
  setPullAccInput: (val: string) => void;
  isPulling: boolean;
  onPullStudy: (acc: string) => void;
  onRefresh: () => void;
  loading: boolean;
  unsyncedCount: number;
  onSyncAll: () => void;
  syncingAll: boolean;
}

export function ClinicPatientFilters({
  search,
  setSearch,
  modality,
  setModality,
  datePreset,
  setDatePreset,
  stageFilter,
  setStageFilter,
  pullAccInput,
  setPullAccInput,
  isPulling,
  onPullStudy,
  onRefresh,
  loading,
  unsyncedCount,
  onSyncAll,
  syncingAll,
}: ClinicPatientFiltersProps) {
  return (
    <div className="p-4 rounded-2xl border border-border/70 bg-card shadow-xs space-y-3">
      {/* Title Bar & Sync All Action */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            <span>Single Patient &amp; Storage Stage Explorer</span>
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Search patients across Hospital PACS, verify Medical Sandbox cache (<span className="font-mono text-foreground font-semibold">C:\MedicalSandbox\OrthancStorage</span>), and purge or upload to S3.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {unsyncedCount > 0 && (
            <Button
              size="sm"
              onClick={onSyncAll}
              disabled={syncingAll || loading}
              className="h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 cursor-pointer"
              title="Upload all resident sandbox studies to S3 cloud storage"
            >
              <UploadCloud className={`w-3.5 h-3.5 ${syncingAll ? 'animate-bounce' : ''}`} />
              <span>{syncingAll ? 'Syncing...' : `Upload All to S3 (${unsyncedCount})`}</span>
            </Button>
          )}

          <Button
            size="sm"
            variant="outline"
            onClick={onRefresh}
            disabled={loading}
            className="h-8 px-2.5 text-xs gap-1.5 cursor-pointer"
            title="Refresh patient list and disk telemetry"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2 pt-1">
        <div className="relative md:col-span-2">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient name, MRN, accession..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-border bg-background text-foreground text-xs focus:ring-1 focus:ring-primary focus:outline-none placeholder:text-muted-foreground"
          />
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-xl border border-border bg-muted/40">
          {['ALL', 'MR', 'CT'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModality(m)}
              className={`flex-1 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                modality === m
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <select
          value={datePreset}
          onChange={(e) => setDatePreset(e.target.value as any)}
          className="px-3 py-1.5 rounded-xl border border-border bg-background text-foreground text-xs font-medium focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
        >
          <option value="today">Today's Scans</option>
          <option value="yesterday">Yesterday's Scans</option>
          <option value="48h">Last 48 Hours</option>
          <option value="7d">Last 7 Days</option>
          <option value="all">All Dates</option>
        </select>

        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as any)}
          className="px-3 py-1.5 rounded-xl border border-border bg-background text-foreground text-xs font-medium focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
        >
          <option value="all">All Storage Stages</option>
          <option value="sandbox">In Sandbox (Disk)</option>
          <option value="s3">Synced to S3 Cloud</option>
          <option value="pacs">Hospital PACS Only</option>
        </select>
      </div>

      {/* On-Demand Targeted Pull Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pullAccInput.trim()) onPullStudy(pullAccInput.trim());
        }}
        className="flex items-center gap-2 pt-1 border-t border-border/60"
      >
        <input
          type="text"
          value={pullAccInput}
          onChange={(e) => setPullAccInput(e.target.value)}
          placeholder="On-demand pull: enter accession number from scanner (e.g. 2609012345)..."
          className="flex-1 px-3 py-1.5 rounded-xl border border-border bg-background text-foreground text-xs font-mono focus:ring-1 focus:ring-primary focus:outline-none placeholder:text-muted-foreground"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!pullAccInput.trim() || isPulling}
          className="h-8 gap-1.5 text-xs bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 cursor-pointer"
        >
          <DownloadCloud className={`w-3.5 h-3.5 ${isPulling ? 'animate-bounce' : ''}`} />
          <span>Pull to Sandbox</span>
        </Button>
      </form>
    </div>
  );
}
