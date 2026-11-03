'use client';

import React from 'react';
import { WorklistRowItem } from './worklist-row-item';
import { WorklistSortHeader } from './worklist-sort-header';
import { TablePagination } from '@/components/ui/table-pagination';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import type { PacsStudyResult } from '@/types/pacs';

interface WorklistReportingViewProps {
  cases: PacsStudyResult[];
  loading: boolean;
  totalCount: number;
  pageSize: number;
  currentPage: number;
  totalPages: number;
  isArchive?: boolean;
  isAllSelected: boolean;
  selectedAccessions: Set<string>;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  searchQuery: string;
  syncingHmis: boolean;
  trackingId: string | null;
  updatingId: string | null;
  currentUserId?: string | null;
  currentUserName?: string | null;
  onToggleSelectAll: () => void;
  onToggleSelect: (acc: string) => void;
  onSort: (field: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onStatusChange: (reportId: string | undefined, studyId: string | undefined, newStatus: string, accessionNumber?: string | undefined) => void;
  onOpenReportModal: (st: PacsStudyResult) => void;
  onOpenMergeModal: (st: PacsStudyResult) => void;
  onOpenPendingModal: (st: PacsStudyResult) => void;
  onEditPatient: (st: PacsStudyResult) => void;
  onDeleteCase: (st: PacsStudyResult) => void;
  onFilterPatientMrn: (mrn: string) => void;
  onClaimCase: (acc: string) => Promise<boolean>;
  onReleaseCase: (acc: string) => Promise<boolean>;
  onTrackCase: (acc: string) => Promise<void>;
  onRefresh: () => void;
  onSyncHmis: (opts?: any) => Promise<void>;
}

export function WorklistReportingView({
  cases,
  loading,
  totalCount,
  pageSize,
  currentPage,
  totalPages,
  isArchive = false,
  isAllSelected,
  selectedAccessions,
  sortField,
  sortDirection,
  searchQuery,
  syncingHmis,
  trackingId,
  updatingId,
  currentUserId,
  currentUserName,
  onToggleSelectAll,
  onToggleSelect,
  onSort,
  onPageChange,
  onPageSizeChange,
  onStatusChange,
  onOpenReportModal,
  onOpenMergeModal,
  onOpenPendingModal,
  onEditPatient,
  onDeleteCase,
  onFilterPatientMrn,
  onClaimCase,
  onReleaseCase,
  onTrackCase,
  onRefresh,
  onSyncHmis,
}: WorklistReportingViewProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-col rounded-xl border border-outline-variant/60 bg-card shadow-xs overflow-hidden max-h-[calc(100vh-11rem)] min-h-[420px] relative">
        {loading && (
          <div className="absolute inset-0 bg-surface/50 backdrop-blur-[1px] flex items-center justify-center z-20">
            <span className="text-xs font-semibold text-primary animate-pulse">Loading cases...</span>
          </div>
        )}

        <div className="flex-1 overflow-x-auto overflow-y-auto min-h-0 relative">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 border-b border-outline-variant/60 text-secondary bg-surface-container-low/95 backdrop-blur-xs uppercase tracking-wider font-semibold text-[10px]">
              <tr>
                <th className="py-3 px-3 text-center w-10">
                  <input
                    type="checkbox"
                    checked={Boolean(isAllSelected)}
                    onChange={onToggleSelectAll}
                    className="rounded border-outline-variant text-primary focus:ring-primary h-4 w-4 cursor-pointer align-middle"
                    aria-label="Select all cases on page"
                  />
                </th>
                <WorklistSortHeader
                  label="Patient & Identifiers"
                  field="patient"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={onSort}
                />
                <WorklistSortHeader
                  label="Study & Modality"
                  field="modality"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={onSort}
                  className="w-[220px] max-w-[250px] min-w-[160px]"
                />
                <WorklistSortHeader
                  label="Date & Origin"
                  field="date"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={onSort}
                />
                <WorklistSortHeader
                  label="Status & Lifecycle"
                  field="status"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={onSort}
                />
                <th className="py-3 px-4 text-right w-[150px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {cases.map((study: PacsStudyResult, idx: number) => (
                <WorklistRowItem
                  key={`${study.accessionNumber}-${study.source || 'local'}-${study.localCaseId || study.studyId || idx}`}
                  study={study}
                  isSelected={selectedAccessions.has(study.accessionNumber)}
                  onToggleSelect={onToggleSelect}
                  onStatusChange={onStatusChange}
                  onOpenReportModal={onOpenReportModal}
                  onOpenMergeModal={onOpenMergeModal}
                  onOpenPendingModal={onOpenPendingModal}
                  onEditPatient={onEditPatient}
                  onDeleteCase={onDeleteCase}
                  onFilterPatientMrn={onFilterPatientMrn}
                  onClaimCase={onClaimCase}
                  onReleaseCase={onReleaseCase}
                  onTrackCase={onTrackCase}
                  trackingCase={Boolean(trackingId && trackingId.toLowerCase() === study.accessionNumber.toLowerCase())}
                  currentUserId={currentUserId || undefined}
                  currentUserName={currentUserName || undefined}
                  updatingStatus={Boolean(updatingId && (updatingId === study.studyId || updatingId === study.accessionNumber))}
                  onRefresh={onRefresh}
                />
              ))}
            </tbody>
          </table>

          {cases.length === 0 && !loading && (
            <div className="p-12 text-center text-secondary">
              <p className="font-semibold text-on-surface">No diagnostic cases found in local index</p>
              <p className="text-xs mt-1">Try adjusting your search criteria, modality filter, or source.</p>
              {searchQuery && (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onSyncHmis({ query: searchQuery })}
                    disabled={syncingHmis}
                    className="gap-1.5 text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingHmis ? 'animate-spin' : ''}`} />
                    <span>{syncingHmis ? 'Pulling from HMIS...' : `Search & Pull "${searchQuery}" from HMIS Portal`}</span>
                  </Button>
                  <p className="text-[11px] text-secondary/70">
                    Case may not have synced to the local workstation database yet.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={totalCount}
          itemName="cases"
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </div>
    </div>
  );
}
