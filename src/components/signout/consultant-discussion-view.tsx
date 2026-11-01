'use client';

// Layer 4 (Presentation): Consultant Discussion & Sign-Out Screen
// Strict File Size Invariant: Target < 250 lines, max 350 lines

import React, { useState, useMemo, useEffect } from 'react';
import { RotateCcw, Check, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PositiveFindingsCards } from './positive-findings-cards';
import { ConsultantPatcherPanel } from './consultant-patcher-panel';
import { getSignoutTemplate, isSectionPositive } from '@/services/templates/signout-templates.data';
import { SignoutTemplate, ExtractedPositiveSection, ConsultantPatchResult } from '@/types/signout';
import { ReportEditorState } from '@/hooks/use-report-editor-actions';
import { notify } from '@/services/notification.service';

interface ConsultantDiscussionViewProps {
  report: ReportEditorState;
  setReport: React.Dispatch<React.SetStateAction<ReportEditorState>>;
  modality?: string;
  studyDescription?: string;
  pgrName: string;
  onSwitchToStandard?: () => void;
}

export function ConsultantDiscussionView({
  report,
  setReport,
  modality = 'MRI',
  studyDescription = 'MRI Lumbosacral Spine',
  pgrName,
  onSwitchToStandard,
}: ConsultantDiscussionViewProps) {
  const template: SignoutTemplate = useMemo(() => {
    return getSignoutTemplate(`${modality} ${studyDescription}`);
  }, [modality, studyDescription]);

  const [focusedSectionId, setFocusedSectionId] = useState<string | null>(null);

  // Initialize sectionTexts from template
  const [sectionTexts, setSectionTexts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    template.sections.forEach((s) => {
      map[s.id] = s.normalStandardized;
    });
    return map;
  });

  const [impressionList, setImpressionList] = useState<string[]>(() => [...template.normalImpression]);

  // Hydrate sections from incoming report findings if already present
  useEffect(() => {
    const cleanFindings = report.findings || '';
    if (cleanFindings) {
      setSectionTexts((prev) => {
        const next = { ...prev };
        template.sections.forEach((sec) => {
          const regex = new RegExp(`(?:<strong>)?${sec.heading}:?(?:<\\/strong>)?\\s*([^<]+)`, 'i');
          const match = cleanFindings.match(regex);
          if (match && match[1].trim()) {
            next[sec.id] = match[1].trim();
          }
        });
        return next;
      });
    }
  }, [report.findings, template]);

  // Compile and sync to report editor state
  const syncToReportEditor = (updatedSections: Record<string, string>, updatedImp: string[]) => {
    const findingsHtml = template.sections
      .map((s) => `<p><strong>${s.heading}:</strong> ${updatedSections[s.id] || s.normalStandardized}</p>`)
      .join('');

    const signatureHtml = pgrName ? `<p></p><p><strong><em>Reported by:</em></strong><em> ${pgrName}</em></p>` : '';
    const impHtml = updatedImp.map((i) => `<p>• ${i}</p>`).join('') + signatureHtml;

    setReport((prev) => ({
      ...prev,
      findings: findingsHtml,
      impression: impHtml,
    }));
  };

  const positiveSections: ExtractedPositiveSection[] = useMemo(() => {
    return template.sections
      .map((sec) => ({
        ...sec,
        currentText: sectionTexts[sec.id] || sec.normalStandardized,
        isPositive: isSectionPositive(sectionTexts[sec.id] || sec.normalStandardized, sec),
        baselineNormal: sec.normalStandardized,
      }))
      .filter((s) => s.isPositive);
  }, [template, sectionTexts]);

  const positiveSectionIds = useMemo(() => new Set(positiveSections.map((s) => s.id)), [positiveSections]);

  const handleMarkNormal = (sectionId: string) => {
    const sec = template.sections.find((s) => s.id === sectionId);
    if (!sec) return;
    const next = { ...sectionTexts, [sectionId]: sec.normalStandardized };
    setSectionTexts(next);

    const remainingPositives = template.sections.filter((s) => isSectionPositive(next[s.id], s));
    const nextImp =
      remainingPositives.length > 0
        ? remainingPositives.map((s) => next[s.id])
        : [...template.normalImpression];
    setImpressionList(nextImp);
    syncToReportEditor(next, nextImp);
    notify.info(`Reverted "${sec.shortLabel || sec.heading}" to normal template.`);
  };

  const handleSelectAbnormality = (sectionId: string, text: string, impression?: string) => {
    const sec = template.sections.find((s) => s.id === sectionId);
    if (!sec) return;

    const next = { ...sectionTexts, [sectionId]: text };
    setSectionTexts(next);

    const impText = impression || text;
    const nextImp = [...impressionList.filter((i) => !template.normalImpression.includes(i)), impText];
    setImpressionList(nextImp);

    syncToReportEditor(next, nextImp);
    notify.success(`Set ${sec.shortLabel || sec.heading} finding.`);
  };

  const handleResetAllNormal = () => {
    const resetMap: Record<string, string> = {};
    template.sections.forEach((s) => {
      resetMap[s.id] = s.normalStandardized;
    });
    setSectionTexts(resetMap);
    setImpressionList([...template.normalImpression]);
    syncToReportEditor(resetMap, [...template.normalImpression]);
    notify.info('All sections reset to normal baseline.');
  };

  const handleApplyPatch = (patch: ConsultantPatchResult) => {
    setSectionTexts(patch.patchedSections);
    setImpressionList(patch.patchedImpression);
    syncToReportEditor(patch.patchedSections, patch.patchedImpression);
  };

  const handleFinalizeAndReturn = () => {
    syncToReportEditor(sectionTexts, impressionList);
    notify.success('Final report synced successfully.');
    onSwitchToStandard?.();
  };

  return (
    <div className="flex-1 w-full flex flex-col min-h-0 overflow-hidden font-body text-xs text-on-surface bg-surface select-text">
      {/* 1. Slim Top Protocol Bar */}
      <div className="px-4 py-2 border-b border-outline-variant/30 bg-surface-container-low flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-xs text-on-surface">
            {template.title}
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-surface-container border border-outline-variant/40 text-secondary">
            {positiveSections.length === 0
              ? 'Unremarkable Baseline'
              : `${positiveSections.length} Abnormal ${positiveSections.length === 1 ? 'Finding' : 'Findings'}`}
          </span>
        </div>

        <button
          type="button"
          onClick={handleResetAllNormal}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          title="Reset all sections to normal template"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset All Normal</span>
        </button>
      </div>

      {/* 2. 50/50 Split Body: Left = Positive Findings + Chips | Right = Notes & Mic */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline-variant/30 overflow-hidden">
        {/* Left Column (50%): Positive Findings Cards & Level Chips */}
        <div className="p-3 sm:p-4 overflow-hidden flex flex-col h-full bg-surface">
          <PositiveFindingsCards
            positiveSections={positiveSections}
            allSections={template.sections}
            onTextChange={(id, txt) => {
              const next = { ...sectionTexts, [id]: txt };
              setSectionTexts(next);
              syncToReportEditor(next, impressionList);
            }}
            onMarkNormal={handleMarkNormal}
            onSelectAbnormality={handleSelectAbnormality}
          />
        </div>

        {/* Right Column (50%): Fast Shorthand Consultant Notes & Voice Dictation */}
        <div className="p-3 sm:p-4 overflow-hidden flex flex-col h-full bg-surface-container-lowest/30">
          <ConsultantPatcherPanel
            sections={template.sections}
            positiveSectionIds={positiveSectionIds}
            sectionTexts={sectionTexts}
            impressionList={impressionList}
            focusedSectionId={focusedSectionId}
            onSelectFocusedSection={setFocusedSectionId}
            onApplyPatch={handleApplyPatch}
            modalityTitle={template.title}
          />
        </div>
      </div>

      {/* 3. Bottom Action Bar */}
      <div className="px-4 py-2 border-t border-outline-variant/30 bg-surface-container-low flex items-center justify-between shrink-0 select-none">
        <span className="text-[11px] text-secondary">
          {positiveSections.length === 0
            ? 'Report contains standard normal baseline'
            : `${positiveSections.length} abnormal findings ready to sync`}
        </span>

        {onSwitchToStandard && (
          <Button
            size="sm"
            variant="primary"
            onClick={handleFinalizeAndReturn}
            className="font-semibold text-xs gap-1.5 shadow-xs"
          >
            <span>Sync &amp; Return to Report</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}
