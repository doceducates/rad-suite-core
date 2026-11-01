'use client';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle2, AlertTriangle, X, CloudUpload } from 'lucide-react';
import type { PacsStudyResult } from '@/types/pacs';

interface BatchHmisItemResult {
  accession: string;
  patientName: string;
  mrn?: string;
  status: 'pending' | 'saving' | 'success' | 'failed';
  error?: string;
}

interface MyCasesBatchHmisModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCases: PacsStudyResult[];
  onComplete?: () => void;
  currentUserName?: string;
}

export function MyCasesBatchHmisModal({
  isOpen,
  onClose,
  selectedCases,
  onComplete,
  currentUserName,
}: MyCasesBatchHmisModalProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [results, setResults] = useState<BatchHmisItemResult[]>([]);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setResults(
        selectedCases.map((c) => ({
          accession: c.accessionNumber,
          patientName: c.patientName,
          mrn: c.patientMrn || c.patientId,
          status: 'pending',
        }))
      );
      setCurrentIndex(0);
      setIsRunning(false);
      setFinished(false);
    }
  }, [isOpen, selectedCases]);

  if (!isOpen) return null;

  const startBatchDraftSave = async () => {
    setIsRunning(true);
    setFinished(false);

    for (let i = 0; i < selectedCases.length; i++) {
      const c = selectedCases[i];
      setCurrentIndex(i);

      setResults((prev) =>
        prev.map((r, idx) => (idx === i ? { ...r, status: 'saving' } : r))
      );

      try {
        // Fetch current report findings
        const repRes = await fetch(`/api/reports?studyId=${encodeURIComponent(c.studyId || c.accessionNumber)}`);
        let reportData: any = null;
        let studyData: any = null;
        if (repRes.ok) {
          const json = await repRes.json();
          reportData = json.report;
          studyData = json.study;
        }

        // Fallback: try by accession if findings not found on primary lookup
        if (!reportData?.findings) {
          const accRes = await fetch(`/api/reports?accession=${encodeURIComponent(c.accessionNumber)}`);
          if (accRes.ok) {
            const accJson = await accRes.json();
            if (accJson.report?.findings) {
              reportData = accJson.report;
              studyData = accJson.study || studyData;
            }
          }
        }

        if (!reportData?.findings || reportData.findings.trim().length === 0) {
          setResults((prev) =>
            prev.map((r, idx) =>
              idx === i
                ? { ...r, status: 'failed', error: 'No report findings entered yet' }
                : r
            )
          );
          continue;
        }

        const draftPayload = {
          patientMrn: c.patientMrn || c.patientId || studyData?.patientMrn,
          accessionNumber: c.accessionNumber,
          scanType: c.scanType || studyData?.scanType || c.studyDescription,
          modality: c.modality || studyData?.modality || 'MRI',
          bodyPart: c.bodyPart || studyData?.bodyPart,
          cpt: c.hmisCpt || studyData?.hmisCpt,
          investigationId: c.hmisInvestigationId || studyData?.hmisInvestigationId,
          technique: reportData.technique || `${c.modality || 'MRI'} examination performed.`,
          findings: reportData.findings,
          impression: reportData.impression || '',
          clinicalHistory: (reportData.clinicalHistory && reportData.clinicalHistory.replace(/<[^>]*>/g, '').trim().length > 0)
            ? reportData.clinicalHistory
            : (c.clinicalHistory || studyData?.clinicalHistory || ''),
          pgrName: currentUserName || '',
          consultantName: '',
        };

        const draftRes = await fetch('/api/hmis/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draftPayload),
        });

        const draftJson = await draftRes.json();

        if (draftRes.ok && draftJson.success) {
          setResults((prev) =>
            prev.map((r, idx) => (idx === i ? { ...r, status: 'success' } : r))
          );
        } else {
          setResults((prev) =>
            prev.map((r, idx) =>
              idx === i
                ? { ...r, status: 'failed', error: draftJson.error || 'Gateway draft rejected' }
                : r
            )
          );
        }

        // Polite pacing between requests so HMIS gateway session can cleanly finish modal cleanup
        if (i < selectedCases.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      } catch (err: any) {
        setResults((prev) =>
          prev.map((r, idx) =>
            idx === i ? { ...r, status: 'failed', error: err.message } : r
          )
        );
      }
    }

    setIsRunning(false);
    setFinished(true);
    onComplete?.();
  };

  const successCount = results.filter((r) => r.status === 'success').length;
  const failedCount = results.filter((r) => r.status === 'failed').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-surface border border-outline-variant/60 rounded-2xl shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-outline-variant/40">
          <div className="flex items-center gap-2">
            <CloudUpload className="w-5 h-5 text-primary" />
            <h3 className="font-headline font-bold text-sm text-on-surface">
              Batch Save Drafts to HMIS Portal
            </h3>
          </div>
          {!isRunning && (
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-secondary leading-relaxed">
          Saves drafts for <strong>{selectedCases.length} selected cases</strong> directly into the Punjab HMIS Portal. 
          Each case is secured in the durable local vault first.
        </p>

        {/* Progress Bar */}
        {isRunning && (
          <div className="space-y-1.5 py-1">
            <div className="flex justify-between text-[11px] font-mono text-secondary">
              <span>Saving case {currentIndex + 1} of {selectedCases.length}...</span>
              <span>{Math.round(((currentIndex + 1) / selectedCases.length) * 100)}%</span>
            </div>
            <div className="h-2 w-full bg-surface-container-high rounded-full overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${((currentIndex + 1) / selectedCases.length) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Result Items */}
        <div className="max-h-56 overflow-y-auto space-y-1.5 border border-outline-variant/40 rounded-xl p-2 bg-surface-container-lowest text-xs">
          {results.map((r) => (
            <div
              key={r.accession}
              className="flex items-center justify-between p-2 rounded-lg bg-surface-container/50 border border-outline-variant/30 font-mono text-[11px]"
            >
              <div className="min-w-0 pr-2">
                <div className="font-bold text-on-surface truncate">{r.patientName}</div>
                <div className="text-[10px] text-secondary">ACC: {r.accession} {r.mrn && `• MRN: ${r.mrn}`}</div>
              </div>
              <div className="shrink-0 flex items-center gap-1.5">
                {r.status === 'saving' && (
                  <span className="flex items-center gap-1 text-primary text-[10px]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                  </span>
                )}
                {r.status === 'success' && (
                  <span className="flex items-center gap-1 text-emerald-500 text-[10px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Draft Saved
                  </span>
                )}
                {r.status === 'failed' && (
                  <span className="flex items-center gap-1 text-rose-500 text-[10px] font-bold" title={r.error}>
                    <AlertTriangle className="w-3.5 h-3.5" /> Failed
                  </span>
                )}
                {r.status === 'pending' && (
                  <span className="text-secondary/60 text-[10px]">Pending</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {finished && (
          <div className="p-2.5 rounded-xl bg-surface-container border border-outline-variant/60 flex items-center justify-between text-xs">
            <span className="text-on-surface font-medium">
              Completed: <strong className="text-emerald-500">{successCount} saved</strong>
              {failedCount > 0 && <span className="text-rose-500 ml-1.5">({failedCount} failed)</span>}
            </span>
            <Button size="sm" variant="outline" onClick={onClose} className="h-7 text-xs">
              Done
            </Button>
          </div>
        )}

        {/* Footer controls */}
        {!isRunning && !finished && (
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant/40">
            <Button size="sm" variant="ghost" onClick={onClose} className="cursor-pointer text-xs">
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={startBatchDraftSave}
              className="gap-1.5 cursor-pointer text-xs"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>Start Batch Draft Save ({selectedCases.length})</span>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
