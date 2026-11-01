'use client';

import React from 'react';
import Link from 'next/link';
import { X, ExternalLink, Copy, Check, Edit3, Eye, Printer } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { formatPatientSummary } from '@/lib/clipboard';
import { getModalityColor, formatDicomDob, cn } from '@/lib/utils';
import type { PacsStudyResult } from '@/types/pacs';

interface WorklistReportModalHeaderProps {
  study: PacsStudyResult;
  copied: boolean;
  onCopyReport: () => void;
  onPrintOfficialReport?: () => void;
  onEditPatient?: () => void;
  onClose: () => void;
  viewMode?: 'read' | 'edit';
  onViewModeChange?: (mode: 'read' | 'edit') => void;
}

export function WorklistReportModalHeader({
  study,
  copied,
  onCopyReport,
  onPrintOfficialReport,
  onEditPatient,
  onClose,
  viewMode = 'read',
  onViewModeChange,
}: WorklistReportModalHeaderProps) {
  return (
    <div className="px-5 py-3 border-b border-outline-variant/60 bg-surface-container flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`px-2 py-0.5 rounded font-bold text-xs border ${getModalityColor(study.modality)}`}>
          {study.modality}
        </span>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-on-surface">{study.patientName}</span>
            <CopyButton
              text={() =>
                formatPatientSummary({
                  patientName: study.patientName,
                  mrn: study.patientId || study.patientMrn,
                  accessionNumber: study.accessionNumber,
                  age: study.age,
                  gender: study.gender,
                  modality: study.modality,
                  studyDescription: study.studyDescription,
                  studyDate: study.studyDate,
                  studyTime: study.studyTime,
                  dateOfBirth: study.dateOfBirth,
                  department: study.department,
                })
              }
              title="Copy full patient & exam details"
              ariaLabel={`Copy full details for ${study.patientName}`}
              size="xs"
            />
            {onEditPatient && (
              <button
                type="button"
                onClick={onEditPatient}
                title="Edit patient & study details"
                className="p-1 rounded text-secondary hover:text-primary hover:bg-surface-container-high transition-colors cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
              </button>
            )}
            <span className="text-[11px] text-secondary font-mono">
              ({study.age > 0 ? `${study.age}y` : 'Age N/A'}, {study.gender})
            </span>
          </div>
          <div className="text-[10px] text-secondary font-mono flex items-center gap-2 mt-0.5">
            <span className="flex items-center gap-1">
              Acc: {study.accessionNumber}
              <CopyButton text={study.accessionNumber} title="Copy Accession" size="xs" />
            </span>
            <span>•</span>
            <span className="flex items-center gap-1">
              MRN: {study.patientId || study.patientMrn || 'N/A'}
              {(study.patientId || study.patientMrn) && (
                <CopyButton
                  text={study.patientId || study.patientMrn || ''}
                  title="Copy MRN"
                  size="xs"
                />
              )}
            </span>
            {study.dateOfBirth && (
              <>
                <span>•</span>
                <span>DOB: {formatDicomDob(study.dateOfBirth)}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Formatted vs Edit View Segmented Control */}
        {onViewModeChange && (
          <div className="flex items-center bg-surface-container-high p-0.5 rounded-lg border border-outline-variant/60">
            <button
              type="button"
              onClick={() => onViewModeChange('read')}
              className={cn(
                "flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                viewMode === 'read'
                  ? "bg-surface text-primary shadow-xs"
                  : "text-secondary hover:text-on-surface"
              )}
              title="Formatted Clinical Report View"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Formatted</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('edit')}
              className={cn(
                "flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer",
                viewMode === 'edit'
                  ? "bg-surface text-primary shadow-xs"
                  : "text-secondary hover:text-on-surface"
              )}
              title="Edit Report Fields"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          </div>
        )}

        {onPrintOfficialReport && (
          <button
            type="button"
            onClick={onPrintOfficialReport}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 text-[11px] font-semibold transition-colors cursor-pointer"
            title="Print Official LGH / PGMI Stationery Report for Patient"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        )}

        <button
          type="button"
          onClick={onCopyReport}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-outline-variant text-[11px] text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          title="Copy formatted consultation report"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-secondary" />}
          <span>{copied ? 'Copied' : 'Copy Report'}</span>
        </button>
        <Link
          href={`/workspace/${encodeURIComponent(study.accessionNumber)}`}
          className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-lg border border-outline-variant text-[11px] text-primary hover:bg-surface-container-high transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Full Workspace</span>
        </Link>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-secondary hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
