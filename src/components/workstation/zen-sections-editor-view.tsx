'use client';

import React from 'react';
import { ClinicalEditor } from '@/components/editor/clinical-editor';
import { ReportEditorState } from '@/hooks/use-report-editor-actions';
import { useReportSectionSizes } from '@/hooks/use-report-section-sizes';
import { ZenSectionResizer } from './zen-section-resizer';
import { ZenSectionHeader } from './zen-section-header';
import { CompanionTab } from '@/hooks/use-companion-panel';
import { HmisNormalTemplate } from '@/types/templates';

interface ZenSectionsEditorViewProps {
  report: ReportEditorState;
  setReport: React.Dispatch<React.SetStateAction<ReportEditorState>>;
  studyId: string;
  modality?: string;
  studyDescription?: string;
  templateRev: number;
  readOnly?: boolean;
  onOpenCompanionTab?: (tab: CompanionTab) => void;
  onApplyTemplate?: (tpl: HmisNormalTemplate) => void;
  onSaveAsTemplate?: () => void;
}

function stripHtml(html?: string): string {
  if (!html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function ZenSectionsEditorView({
  report,
  setReport,
  studyId,
  modality = 'CT',
  templateRev,
  readOnly = false,
  onApplyTemplate,
  onSaveAsTemplate,
}: ZenSectionsEditorViewProps) {
  const {
    historyHeight,
    impressionHeight,
    isHistoryCollapsed,
    isFindingsCollapsed,
    isImpressionCollapsed,
    toggleHistoryCollapse,
    toggleFindingsCollapse,
    toggleImpressionCollapse,
    resizeHistory,
    resizeImpression,
    resetSizes,
  } = useReportSectionSizes();

  const patientContext = {
    modality,
    clinicalHistory: report.clinicalHistory,
  };

  const historyPreview = stripHtml(report.clinicalHistory);
  const findingsPreview = stripHtml(report.findings);
  const impressionPreview = stripHtml(report.impression);

  const findingsWithTechnique = React.useMemo(() => {
    if (!report.findings) return '';
    if (report.technique && !/<h3>\s*Technique\s*<\/h3>|<strong[^>]*>\s*Technique\s*[:<]/i.test(report.findings)) {
      return `<h3>Technique</h3><p>${report.technique}</p><h3>Findings</h3>${report.findings}`;
    }
    return report.findings;
  }, [report.findings, report.technique]);

  return (
    <div className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-2 flex flex-col min-h-0 overflow-hidden font-body text-[13px] text-on-surface leading-relaxed">
      {/* Section 1: Clinical History */}
      <div
        style={isHistoryCollapsed ? undefined : { height: `${historyHeight}px` }}
        className={`flex flex-col min-h-0 shrink-0 ${isHistoryCollapsed ? 'py-1' : 'pb-1'}`}
      >
        <ZenSectionHeader
          title="History"
          isCollapsed={isHistoryCollapsed}
          onToggleCollapse={toggleHistoryCollapse}
          previewText={historyPreview}
          copyContent={report.clinicalHistory}
          copyTitle="Copy Clinical History to Clipboard"
        />
        {!isHistoryCollapsed && (
          <div className="flex-1 min-h-0">
            <ClinicalEditor
              key={`history-${studyId}-${templateRev}`}
              content={report.clinicalHistory || ''}
              onChange={(clinicalHistory) => setReport((p) => ({ ...p, clinicalHistory }))}
              placeholder="Enter clinical symptoms, indication, or intake history..."
              minHeight="100%"
              modality={modality}
              activeSection="history"
              viewMode="split"
              className="h-full"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        )}
      </div>

      {/* Resizer Handle between History and Findings */}
      {!isHistoryCollapsed && !isFindingsCollapsed && (
        <ZenSectionResizer
          onDelta={resizeHistory}
          onReset={resetSizes}
          title="Drag up/down to resize History & Findings (Double click to reset)"
        />
      )}

      {/* Section 2: Findings */}
      <div
        className={`flex flex-col min-h-0 overflow-hidden ${
          isFindingsCollapsed ? 'shrink-0 py-1' : 'flex-1 min-h-[120px] pt-1 pb-1'
        }`}
      >
        <ZenSectionHeader
          title="Findings"
          isCollapsed={isFindingsCollapsed}
          onToggleCollapse={toggleFindingsCollapse}
          previewText={findingsPreview}
          copyContent={findingsWithTechnique}
          richHtml={true}
          copyTitle="Copy Findings (with Technique) to Clipboard"
          badge={
            report.criticalFinding ? (
              <span className="font-mono text-[10px] text-error font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-error" />
                Critical Finding Present
              </span>
            ) : undefined
          }
        />
        {!isFindingsCollapsed && (
          <div className="flex-1 min-h-0">
            <ClinicalEditor
              key={`findings-${studyId}-${templateRev}`}
              content={report.findings}
              onChange={(findings) => setReport((p) => ({ ...p, findings }))}
              placeholder="Document anatomical findings or type / for AI commands..."
              minHeight="100%"
              modality={modality}
              activeSection="findings"
              viewMode="split"
              className="h-full"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        )}
      </div>

      {/* Resizer Handle between Findings and Impression */}
      {!isFindingsCollapsed && !isImpressionCollapsed && (
        <ZenSectionResizer
          onDelta={resizeImpression}
          onReset={resetSizes}
          title="Drag up/down to resize Findings & Impression (Double click to reset)"
        />
      )}

      {/* Section 3: Impression */}
      <div
        style={isImpressionCollapsed ? undefined : { height: `${impressionHeight}px` }}
        className={`flex flex-col min-h-0 shrink-0 overflow-hidden ${
          isImpressionCollapsed ? 'py-1' : 'pt-1'
        }`}
      >
        <ZenSectionHeader
          title="Impression"
          isCollapsed={isImpressionCollapsed}
          onToggleCollapse={toggleImpressionCollapse}
          previewText={impressionPreview}
          copyContent={report.impression}
          richHtml={true}
          copyTitle="Copy Impression to Clipboard"
        />
        {!isImpressionCollapsed && (
          <div className="flex-1 min-h-0">
            <ClinicalEditor
              key={`impression-${studyId}-${templateRev}`}
              content={report.impression}
              onChange={(impression) => setReport((p) => ({ ...p, impression }))}
              placeholder="Document numbered diagnostic impressions..."
              minHeight="100%"
              modality={modality}
              activeSection="impression"
              viewMode="split"
              className="h-full"
              patientContext={patientContext}
              readOnly={readOnly}
            />
          </div>
        )}
      </div>
    </div>
  );
}
