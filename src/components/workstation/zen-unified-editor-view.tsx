'use client';

import React from 'react';
import { CopyButton } from '@/components/ui/copy-button';
import { ClinicalEditor } from '@/components/editor/clinical-editor';
import { ReportEditorState } from '@/hooks/use-report-editor-actions';
import { CompanionTab } from '@/hooks/use-companion-panel';
import { HmisNormalTemplate } from '@/types/templates';

interface ZenUnifiedEditorViewProps {
  report: ReportEditorState;
  setReport: React.Dispatch<React.SetStateAction<ReportEditorState>>;
  studyId: string;
  modality?: string;
  templateRev: number;
  readOnly?: boolean;
  onOpenCompanionTab?: (tab: CompanionTab) => void;
  onApplyTemplate?: (tpl: HmisNormalTemplate) => void;
  onSaveAsTemplate?: () => void;
  onOpenCopilotChat?: () => void;
  onQuickPolishWholeReport?: () => void;
  isPolishingWholeReport?: boolean;
}

export function ZenUnifiedEditorView({
  report,
  setReport,
  studyId,
  modality = 'CT',
  templateRev,
  readOnly = false,
  patientContext: patientContextOverride,
}: ZenUnifiedEditorViewProps & { patientContext?: any }) {
  const patientContext = patientContextOverride || {
    modality,
    clinicalHistory: report.clinicalHistory,
  };

  const findingsWithTechnique = React.useMemo(() => {
    if (!report.findings) return '';
    if (report.technique && !/<h3>\s*Technique\s*<\/h3>|<strong[^>]*>\s*Technique\s*[:<]/i.test(report.findings)) {
      return `<h3>Technique</h3><p>${report.technique}</p><h3>Findings</h3>${report.findings}`;
    }
    return report.findings;
  }, [report.findings, report.technique]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-4 w-full select-text bg-surface">
      <div className="max-w-3xl mx-auto space-y-6 font-body text-[13px] text-on-surface leading-relaxed pb-24">
        {/* Section 1: Clinical History */}
        <section className="space-y-2">
          <div className="flex items-center justify-between pb-1 border-b border-outline-variant/30 select-none">
            <div className="flex items-center gap-1.5">
              <span className="font-headline text-[12px] font-bold uppercase tracking-wider text-primary">
                Clinical History
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {report.clinicalHistory && (
                <CopyButton
                  text={report.clinicalHistory}
                  htmlContent
                  variant="ghost"
                  size="xs"
                  label="Copy"
                  className="text-secondary hover:text-primary hover:bg-surface-container px-2 py-0.5 rounded text-[11px] font-medium transition-colors"
                  title="Copy Clinical History to Clipboard"
                />
              )}
            </div>
          </div>
          <div className="pt-1">
            <ClinicalEditor
              key={`unified-history-${studyId}-${templateRev}`}
              content={report.clinicalHistory || ''}
              onChange={(clinicalHistory) => setReport((p) => ({ ...p, clinicalHistory }))}
              placeholder="Enter clinical symptoms, indication, or intake history..."
              minHeight="80px"
              modality={modality}
              activeSection="history"
              viewMode="fullscreen"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        </section>

        {/* Section 2: Findings */}
        <section className="space-y-2">
          <div className="flex items-center justify-between pb-1 border-b border-outline-variant/30 select-none">
            <div className="flex items-center gap-1.5">
              <span className="font-headline text-[12px] font-bold uppercase tracking-wider text-primary">
                Findings
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {report.criticalFinding && (
                <span className="font-mono text-[10px] text-error font-bold flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-error animate-pulse" />
                  Critical Finding
                </span>
              )}
              {report.findings && (
                <CopyButton
                  text={findingsWithTechnique}
                  richHtml
                  variant="ghost"
                  size="xs"
                  label="Copy"
                  className="text-secondary hover:text-primary hover:bg-surface-container px-2 py-0.5 rounded text-[11px] font-medium transition-colors"
                  title="Copy Findings (with Technique) to Clipboard"
                />
              )}
            </div>
          </div>
          <div className="pt-1">
            <ClinicalEditor
              key={`unified-findings-${studyId}-${templateRev}`}
              content={report.findings}
              onChange={(findings) => setReport((p) => ({ ...p, findings }))}
              placeholder="Document anatomical findings or type / for AI commands..."
              minHeight="220px"
              modality={modality}
              activeSection="findings"
              viewMode="fullscreen"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        </section>

        {/* Section 3: Impression */}
        <section className="space-y-2">
          <div className="flex items-center justify-between pb-1 border-b border-outline-variant/30 select-none">
            <div className="flex items-center gap-1.5">
              <span className="font-headline text-[12px] font-bold uppercase tracking-wider text-primary">
                Impression
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {report.impression && (
                <CopyButton
                  text={report.impression}
                  richHtml
                  variant="ghost"
                  size="xs"
                  label="Copy"
                  className="text-secondary hover:text-primary hover:bg-surface-container px-2 py-0.5 rounded text-[11px] font-medium transition-colors"
                  title="Copy Impression to Clipboard"
                />
              )}
            </div>
          </div>
          <div className="pt-1">
            <ClinicalEditor
              key={`unified-impression-${studyId}-${templateRev}`}
              content={report.impression}
              onChange={(impression) => setReport((p) => ({ ...p, impression }))}
              placeholder="Document numbered diagnostic impressions..."
              minHeight="140px"
              modality={modality}
              activeSection="impression"
              viewMode="fullscreen"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
