'use client';

// Layer 4 (Presentation): Consultant Discussion & Sign-Out Screen
// Strict File Size Invariant: Target < 250 lines, max 350 lines

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowRight, RotateCcw, Check, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DiscussionPositiveFindingsList } from './discussion-positive-findings-list';
import { DiscussionNotesPanel } from './discussion-notes-panel';
import {
  type DiscussionFinding,
  compileDiscussionToReportHtml,
} from '@/lib/discussion-compiler';
import { ReportEditorState } from '@/hooks/use-report-editor-actions';
import { notify } from '@/services/notification.service';

interface ConsultantDiscussionViewProps {
  report: ReportEditorState;
  setReport: React.Dispatch<React.SetStateAction<ReportEditorState>>;
  modality?: string;
  studyDescription?: string;
  pgrName: string;
  onSwitchToStandard?: () => void;
  studyId?: string;
  accessionNumber?: string;
  reportId?: string;
  onSave?: (newStatus?: string, milestoneTag?: string) => Promise<any> | void;
  currentVersion?: number;
}

export function ConsultantDiscussionView({
  report,
  setReport,
  modality = 'MRI',
  studyDescription = 'MRI Spine',
  pgrName,
  onSwitchToStandard,
  studyId,
  accessionNumber,
  reportId,
  onSave,
  currentVersion = 1,
}: ConsultantDiscussionViewProps) {
  const [findings, setFindings] = useState<DiscussionFinding[]>([]);
  const [notes, setNotes] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const identifier = reportId || accessionNumber || studyId;
  const isInitialLoadRef = useRef(true);

  // 1. Fetch persistent discussion data from database
  useEffect(() => {
    if (!identifier) return;
    let isCancelled = false;

    async function loadData() {
      try {
        const res = await fetch(`/api/reports/${encodeURIComponent(identifier!)}/discussion`);
        if (res.ok) {
          const json = await res.json();
          if (!isCancelled && json.discussion) {
            setFindings(json.discussion.positiveFindings || []);
            setNotes(json.discussion.consultantNotes || '');
            setIsLoaded(true);
            return;
          }
        }
      } catch (err) {
        console.warn('Could not load discussion summary from database:', err);
      }

      if (!isCancelled) {
        setIsLoaded(true);
      }
    }

    loadData();
    return () => {
      isCancelled = true;
    };
  }, [identifier]);

  // 2. Continuous debounced auto-save to database
  useEffect(() => {
    if (isInitialLoadRef.current) {
      if (isLoaded) isInitialLoadRef.current = false;
      return;
    }
    if (!identifier || !isLoaded) return;

    const timer = setTimeout(async () => {
      setIsSavingDb(true);
      try {
        const res = await fetch(`/api/reports/${encodeURIComponent(identifier)}/discussion`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            positiveFindings: findings,
            consultantNotes: notes,
          }),
        });
        if (res.ok) {
          setLastSavedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        }
      } catch (err) {
        console.warn('Failed auto-saving discussion:', err);
      } finally {
        setIsSavingDb(false);
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [findings, notes, identifier, isLoaded]);

  // Positive findings management
  const handleUpdateFinding = useCallback((id: string, updated: Partial<DiscussionFinding>) => {
    setFindings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updated } : item))
    );
  }, []);

  const handleAddFinding = useCallback(() => {
    const newId = `f-${Date.now()}`;
    setFindings((prev) => [
      ...prev,
      { id: newId, label: 'New Level', text: '' },
    ]);
  }, []);

  const handleDeleteFinding = useCallback((id: string) => {
    setFindings((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleResetAll = useCallback(() => {
    setFindings([]);
    setNotes('');
    notify.info('Discussion cleared to baseline normal.');
  }, []);

  // 3. Sync to main report & create new immutable version
  const handleSyncToMainReport = async () => {
    setIsSyncing(true);
    try {
      // Compile findings and notes into clinical HTML
      const { findingsHtml, impressionHtml } = compileDiscussionToReportHtml(
        findings,
        notes,
        pgrName,
        report.technique
      );

      // Update in-memory report state
      setReport((prev) => ({
        ...prev,
        findings: findingsHtml,
        impression: impressionHtml,
      }));

      // Immediately persist to report table and trigger version revision
      const nextVer = (currentVersion || 1) + 1;
      const tag = `Synced from Discussion (v${nextVer})`;

      if (onSave) {
        await onSave(undefined, tag);
      } else if (identifier) {
        await fetch(`/api/reports/${encodeURIComponent(identifier)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            findings: findingsHtml,
            impression: impressionHtml,
            milestoneTag: tag,
          }),
        });
      }

      notify.success(`Report synced and Version ${nextVer} recorded!`);
      onSwitchToStandard?.();
    } catch (err: any) {
      notify.error('Failed to sync discussion to main report', err.message);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex-1 w-full flex flex-col min-h-0 overflow-hidden font-body text-xs text-on-surface bg-surface select-text">
      {/* 1. Header Bar: Status, Saving Indicator & Reset */}
      <div className="px-4 py-2 border-b border-outline-variant/30 bg-surface-container-low flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-xs text-on-surface">
            {studyDescription || modality}
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-surface-container border border-outline-variant/40 text-secondary">
            {findings.length === 0 ? 'Unremarkable Baseline' : `${findings.length} Positive Findings`}
          </span>
          {isSavingDb && (
            <span className="inline-flex items-center gap-1 text-[11px] text-primary/80 animate-pulse">
              <Loader2 className="w-3 h-3 animate-spin" /> Saving...
            </span>
          )}
          {!isSavingDb && lastSavedTime && (
            <span className="text-[10px] text-secondary/60">
              Saved at {lastSavedTime}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleResetAll}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          title="Clear all positive findings to baseline"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset Baseline</span>
        </button>
      </div>

      {/* 2. Clean 50/50 Split Workspace: Left = Editable Positive Findings | Right = Additional Notes */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline-variant/30 overflow-hidden">
        {/* Left Column (50%): Positive Findings Editor */}
        <div className="p-3 sm:p-4 overflow-hidden flex flex-col h-full bg-surface">
          <DiscussionPositiveFindingsList
            findings={findings}
            onUpdateFinding={handleUpdateFinding}
            onAddFinding={handleAddFinding}
            onDeleteFinding={handleDeleteFinding}
          />
        </div>

        {/* Right Column (50%): Notes & Voice Dictation Panel */}
        <div className="p-3 sm:p-4 overflow-hidden flex flex-col h-full bg-surface-container-lowest/30">
          <DiscussionNotesPanel
            notes={notes}
            onNotesChange={setNotes}
            onClearNotes={() => setNotes('')}
          />
        </div>
      </div>

      {/* 3. Bottom Action Bar */}
      <div className="px-4 py-2 border-t border-outline-variant/30 bg-surface-container-low flex items-center justify-between shrink-0 select-none">
        <span className="text-[11px] text-secondary">
          {findings.length === 0
            ? 'Baseline normal • Ready to sync'
            : `${findings.length} positive ${findings.length === 1 ? 'finding' : 'findings'} ready to compile • Report v${currentVersion}`}
        </span>

        <Button
          size="sm"
          variant="primary"
          onClick={handleSyncToMainReport}
          isLoading={isSyncing}
          className="font-semibold text-xs gap-1.5 shadow-xs px-3.5 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-on-primary" />
          <span>Sync to Main Report (v{(currentVersion || 1) + 1})</span>
          <ArrowRight className="w-3.5 h-3.5 ml-1" />
        </Button>
      </div>
    </div>
  );
}
