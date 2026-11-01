'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Clock, RefreshCw, UserMinus } from 'lucide-react';
import { formatDicomDateTime, formatTime } from '@/lib/utils';
import {
  WorklistSourceBadge,
  WorklistHmisStatusBadge,
  WorklistPendingBadge,
} from './worklist-badges';
import { WorklistPatientCell } from './worklist-patient-cell';
import { WorklistMultiStudyList } from './worklist-multi-study-list';
import { WorklistRowActions } from './worklist-row-actions';
import { WorklistStatusActionMenu, getStatusBadgeClass } from './worklist-status-action-menu';
import type { PacsStudyResult } from '@/types/pacs';

interface WorklistRowItemProps {
  study: PacsStudyResult;
  isMyCases?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (accessionNumber: string) => void;
  onStatusChange?: (reportId: string | undefined, studyId: string | undefined, newStatus: string, accessionNumber?: string) => void;
  onOpenReportModal?: (study: PacsStudyResult) => void;
  onOpenOfficialReport?: (study: PacsStudyResult) => void;
  onOpenMergeModal?: (study: PacsStudyResult) => void;
  onOpenPendingModal?: (study: PacsStudyResult) => void;
  onEditPatient?: (study: PacsStudyResult) => void;
  onDeleteCase?: (study: PacsStudyResult) => void;
  onFilterPatientMrn?: (mrn: string) => void;
  onClaimCase?: (accessionNumber: string) => void;
  onReleaseCase?: (accessionNumber: string) => void;
  onTrackCase?: (accessionNumber: string) => void;
  trackingCase?: boolean;
  currentUserId?: string;
  currentUserName?: string;
  updatingStatus?: boolean;
  onRefresh?: () => void;
}

export function WorklistRowItem({
  study,
  isMyCases = false,
  isSelected,
  onToggleSelect,
  onStatusChange,
  onOpenReportModal,
  onOpenOfficialReport,
  onOpenMergeModal,
  onOpenPendingModal,
  onEditPatient,
  onDeleteCase,
  onFilterPatientMrn,
  onClaimCase,
  onReleaseCase,
  onTrackCase,
  trackingCase,
  currentUserId,
  currentUserName,
  updatingStatus,
  onRefresh,
}: WorklistRowItemProps) {
  const router = useRouter();
  const isStat = (study.priority || '').toLowerCase() === 'stat';
  const currentStatus = study.status || 'scheduled';

  return (
    <tr
      onClick={() => router.push(`/workstation/${encodeURIComponent(study.accessionNumber)}`)}
      className={`hover:bg-surface-container/60 transition-colors group cursor-pointer text-xs ${
        isSelected ? 'bg-primary/5 dark:bg-primary/10' : ''
      }`}
    >
      {/* 1. Selection Checkbox */}
      <td className="py-2.5 px-3 text-center w-10" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={Boolean(isSelected)}
          onChange={() => onToggleSelect?.(study.accessionNumber)}
          className="rounded border-outline-variant text-primary focus:ring-primary h-4 w-4 cursor-pointer align-middle"
          aria-label={`Select case ${study.accessionNumber}`}
        />
      </td>

      {/* 2. Patient & Identifiers (Consolidated) */}
      <WorklistPatientCell
        study={study}
        onEditPatient={onEditPatient}
        onOpenMergeModal={onOpenMergeModal}
        onFilterPatientMrn={onFilterPatientMrn}
      />

      {/* 3. Study & Modality (Single or Multi-Study Order) */}
      <td className="py-2.5 px-4 w-[220px] max-w-[250px] min-w-[160px]">
        <WorklistMultiStudyList study={study} isStat={isStat} />
      </td>

      {/* 4. Date (Taken & Scan) */}
      <td className="py-2.5 px-4 min-w-[130px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
        {study.claimedAt ? (
          <div>
            <div className="text-on-surface font-medium text-[11px] font-mono flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-primary font-sans">Taken:</span>
              <span>{formatDicomDateTime(study.claimedAt)}</span>
            </div>
            <div className="text-secondary text-[10px] font-mono mt-0.5 flex items-center gap-1.5" title="Original HMIS / Study Acquisition Date">
              <span className="text-[10px] text-secondary/70 font-sans">Scan:</span>
              <span>{formatDicomDateTime(study.studyDate, study.studyTime)}</span>
            </div>
          </div>
        ) : (
          <div className="text-on-surface font-medium text-[11px] font-mono">
            {formatDicomDateTime(study.studyDate, study.studyTime)}
          </div>
        )}
        {!isMyCases ? (
          <div className="flex flex-col gap-1 items-start mt-1">
            <div className="flex items-center gap-1">
              <WorklistSourceBadge source={study.source} />
              {onTrackCase && (
                <button
                  type="button"
                  onClick={() => onTrackCase(study.accessionNumber)}
                  disabled={trackingCase}
                  title="Refresh HMIS Tracking Status"
                  className="p-1 rounded text-secondary hover:text-primary hover:bg-surface-container transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${trackingCase ? 'animate-spin text-primary' : ''}`} />
                </button>
              )}
            </div>
            <WorklistHmisStatusBadge study={study} />
          </div>
        ) : (
          <div className="text-[10px] text-secondary font-mono mt-0.5">
            {study.source === 'remote_node' ? 'Edge Node' : 'Hospital PACS'}
          </div>
        )}
      </td>

      {/* 5. Status */}
      <td className="py-2.5 px-4 min-w-[150px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-col gap-1 items-start">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Reusable Workflow Status Action Menu */}
            {onStatusChange ? (
              <WorklistStatusActionMenu
                value={currentStatus}
                disabled={updatingStatus}
                triggerMode="badge"
                onChange={(next) => {
                  if (next === 'pending' && onOpenPendingModal) {
                    onOpenPendingModal(study);
                  } else if (onStatusChange) {
                    onStatusChange(study.reportId, study.studyId, next, study.accessionNumber);
                  }
                }}
              />
            ) : (
              <span className={`px-2 py-0.5 rounded border font-semibold text-[11px] ${getStatusBadgeClass(currentStatus)}`}>
                {currentStatus}
              </span>
            )}

            {/* In My Cases: Clean Release Button next to status */}
            {isMyCases && onReleaseCase && (
              <button
                type="button"
                onClick={() => onReleaseCase(study.accessionNumber)}
                title="Release case back to general hospital worklist pool"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold text-secondary hover:text-amber-600 hover:bg-amber-500/10 border border-outline-variant/40 hover:border-amber-500/30 transition-colors cursor-pointer"
              >
                <UserMinus className="w-3 h-3" />
                <span>Release</span>
              </button>
            )}
          </div>

          {(currentStatus === 'pending' || Boolean(study.pendingReason)) && (
            <div className="mt-0.5">
              <WorklistPendingBadge
                study={study}
                onClick={onOpenPendingModal ? () => onOpenPendingModal(study) : undefined}
              />
            </div>
          )}

          {/* In general Worklist (not My Cases), keep original claim/locking badges */}
          {!isMyCases && (
            <div className="mt-1">
              {study.assignedRadiologistId ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border ${
                      study.assignedRadiologistId === currentUserId
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                        : 'bg-surface-container-high text-secondary border-outline-variant/60'
                    }`}
                    title={study.claimedAt ? `Claimed at ${formatTime(study.claimedAt)}` : undefined}
                  >
                    <Clock className="w-3 h-3" />
                    {study.assignedRadiologistId === currentUserId
                      ? '⭐ Claimed by You'
                      : `🔒 ${study.assignedRadiologistName || 'Assigned'}`}
                  </span>
                  {(!currentUserId || study.assignedRadiologistId === currentUserId) && onReleaseCase && (
                    <button
                      type="button"
                      onClick={() => onReleaseCase(study.accessionNumber)}
                      title="Release case back to pool"
                      className="px-1.5 py-0.5 rounded text-[10px] text-secondary hover:text-error hover:bg-error/10 border border-outline-variant/40 transition-colors cursor-pointer"
                    >
                      Release
                    </button>
                  )}
                </div>
              ) : onClaimCase ? (
                <button
                  type="button"
                  onClick={() => onClaimCase(study.accessionNumber)}
                  title="Take up case to start reporting"
                  className="px-2 py-1 rounded-md text-[10px] font-bold bg-primary/15 text-primary hover:bg-primary hover:text-white border border-primary/30 transition-all cursor-pointer shadow-2xs"
                >
                  Take Up Case
                </button>
              ) : (
                <span className="text-[10px] text-secondary/60 italic">Unassigned</span>
              )}
            </div>
          )}
        </div>
      </td>

      {/* 6. Actions */}
      <td className="py-3 px-4 text-right w-[150px]">
        <WorklistRowActions
          study={study}
          onRefresh={onRefresh}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          onOpenReportModal={onOpenReportModal}
          onOpenOfficialReport={onOpenOfficialReport}
          onDeleteCase={onDeleteCase}
        />
      </td>
    </tr>
  );
}
