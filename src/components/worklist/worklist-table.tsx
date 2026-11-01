'use client';

import React, { useState, useMemo } from 'react';
import { WorklistFilterBar } from './worklist-filter-bar';
import { WorklistRowItem } from './worklist-row-item';
import { WorklistModals } from './worklist-modals';
import { WorklistSelectionBar } from './worklist-selection-bar';
import { WorklistSortHeader } from './worklist-sort-header';
import { WorklistArchiveToolbar } from './worklist-archive-toolbar';
import { TablePagination } from '@/components/ui/table-pagination';
import { useWorklistCases, normalizeLegacyRows, type WorklistStats } from '@/hooks/use-worklist-cases';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import type { PacsStudyResult } from '@/types/pacs';

export type { WorklistStats };

interface WorklistTableProps {
  initialCases?: PacsStudyResult[];
  initialTotal?: number;
  initialStats?: WorklistStats;
  initialRows?: any[]; // legacy compatibility
}

export function WorklistTable({
  initialCases = [],
  initialTotal = 0,
  initialStats,
  initialRows,
}: WorklistTableProps) {
  const normalizedInitialCases: PacsStudyResult[] =
    initialCases.length > 0 ? initialCases : normalizeLegacyRows(initialRows);

  const {
    cases,
    setCases,
    totalCount,
    setTotalCount,
    stats,
    loading,
    updatingId,
    currentUserId,
    currentUserName,
    tabFilter,
    setTabFilter,
    departmentFilter,
    setDepartmentFilter,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    modalityFilter,
    setModalityFilter,
    priorityFilter,
    setPriorityFilter,
    showFilmCharges,
    setShowFilmCharges,
    advancedFilters,
    setAdvancedFilters,
    sortField,
    sortDirection,
    handleSort,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    syncingHmis,
    trackingId,
    handleClaimCase,
    handleBatchClaimCases,
    handleReleaseCase,
    handleStatusChange,
    handleTrackCase,
    handleSyncHmis,
    handleReset,
    handleBatchDeleteCases,
    fetchCases,
  } = useWorklistCases(normalizedInitialCases, initialTotal || normalizedInitialCases.length, initialStats) as any;

  const [selectedReportStudy, setSelectedReportStudy] = useState<PacsStudyResult | null>(null);
  const [editingStudy, setEditingStudy] = useState<PacsStudyResult | null>(null);
  const [mergeStudy, setMergeStudy] = useState<PacsStudyResult | null>(null);
  const [deletingStudy, setDeletingStudy] = useState<PacsStudyResult | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [pendingModalStudy, setPendingModalStudy] = useState<PacsStudyResult | null>(null);
  const [selectedAccessions, setSelectedAccessions] = useState<Set<string>>(new Set());

  const totalPages = Math.ceil(totalCount / pageSize);

  const handleToggleSelect = (acc: string) => {
    setSelectedAccessions((prev) => {
      const next = new Set(prev);
      if (next.has(acc)) {
        next.delete(acc);
      } else {
        next.add(acc);
      }
      return next;
    });
  };

  const isAllSelected = cases.length > 0 && cases.every((c: any) => selectedAccessions.has(c.accessionNumber));

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedAccessions(new Set());
    } else {
      setSelectedAccessions(new Set(cases.map((c: any) => c.accessionNumber)));
    }
  };

  const handleConfirmDelete = async (accession: string) => {
    await handleBatchDeleteCases([accession]);
  };

  const selectedCasesList = useMemo(() => {
    return cases.filter((c: any) => selectedAccessions.has(c.accessionNumber));
  }, [cases, selectedAccessions]);

  const handleBatchStatus = async (targetStatus: string) => {
    for (const c of selectedCasesList) {
      await handleStatusChange(c.reportId, c.studyId, targetStatus, c.accessionNumber);
    }
  };

  return (
    <div className="space-y-4 text-xs font-sans">
      {/* Search & Filter Bar */}
      <WorklistFilterBar
        searchQuery={searchQuery}
        onSearchChange={(q) => { setSearchQuery(q); setCurrentPage(1); }}
        statusFilter={statusFilter}
        onStatusChange={(s) => { setStatusFilter(s); setCurrentPage(1); }}
        modalityFilter={modalityFilter}
        onModalityChange={(m) => { setModalityFilter(m); setCurrentPage(1); }}
        priorityFilter={priorityFilter}
        onPriorityChange={(p) => { setPriorityFilter(p); setCurrentPage(1); }}
        tabFilter={tabFilter}
        onTabChange={(t) => { setTabFilter(t); setCurrentPage(1); }}
        departmentFilter={departmentFilter}
        onDepartmentChange={(dept) => { setDepartmentFilter(dept); setCurrentPage(1); }}
        myCasesCount={stats?.myCount}
        unassignedCount={stats?.unassignedCount}
        hmisCount={stats?.hmisCount}
        showFilmCharges={showFilmCharges}
        onToggleShowFilmCharges={setShowFilmCharges}
        filmChargesHiddenCount={stats?.filmChargesHiddenCount}
        syncingHmis={syncingHmis}
        onSyncHmis={() => handleSyncHmis()}
        advancedFilters={advancedFilters}
        onAdvancedChange={(patch) => {
          setAdvancedFilters((prev: any) => ({ ...prev, ...patch }));
          setCurrentPage(1);
        }}
        onReset={() => handleReset()}
        onOpenManualCaseModal={() => setIsManualModalOpen(true)}
        loading={loading}
      />

      {/* Archive & Logbook Toolbar */}
      {tabFilter === 'archive' && (
        <WorklistArchiveToolbar cases={cases} totalCount={totalCount} />
      )}

      {/* Main Table */}
      <div className="flex flex-col rounded-xl border border-outline-variant/60 bg-card shadow-xs overflow-hidden max-h-[calc(100vh-14.5rem)] min-h-[380px] relative">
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
                    onChange={handleToggleSelectAll}
                    className="rounded border-outline-variant text-primary focus:ring-primary h-4 w-4 cursor-pointer align-middle"
                    aria-label="Select all cases on page"
                  />
                </th>
                <WorklistSortHeader
                  label="Patient & Identifiers"
                  field="patient"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={handleSort}
                />
                <WorklistSortHeader
                  label="Study & Modality"
                  field="modality"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={handleSort}
                  className="w-[220px] max-w-[250px] min-w-[160px]"
                />
                <WorklistSortHeader
                  label="Date & Origin"
                  field="date"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={handleSort}
                />
                <WorklistSortHeader
                  label="Status & Claim"
                  field="status"
                  activeField={sortField}
                  direction={sortDirection}
                  onSort={handleSort}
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
                  onToggleSelect={handleToggleSelect}
                  onStatusChange={handleStatusChange}
                  onOpenReportModal={(st) => setSelectedReportStudy(st)}
                  onOpenMergeModal={(st) => setMergeStudy(st)}
                  onOpenPendingModal={(st) => setPendingModalStudy(st)}
                  onEditPatient={(st) => setEditingStudy(st)}
                  onDeleteCase={(st) => setDeletingStudy(st)}
                  onFilterPatientMrn={(mrn) => setSearchQuery(mrn)}
                  onClaimCase={handleClaimCase}
                  onReleaseCase={handleReleaseCase}
                  onTrackCase={handleTrackCase}
                  trackingCase={Boolean(trackingId && trackingId.toLowerCase() === study.accessionNumber.toLowerCase())}
                  currentUserId={currentUserId || undefined}
                  currentUserName={currentUserName || undefined}
                  updatingStatus={Boolean(updatingId && (updatingId === study.studyId || updatingId === study.accessionNumber))}
                  onRefresh={fetchCases}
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
                    onClick={() => handleSyncHmis({ query: searchQuery })}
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

        {/* Responsive Table Pagination */}
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={totalCount}
          itemName="cases"
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => { setPageSize(newSize); setCurrentPage(1); }}
        />
      </div>

      {/* Floating Selection & WhatsApp Handover Bar */}
      <WorklistSelectionBar
        selectedCases={selectedCasesList}
        onClearSelection={() => setSelectedAccessions(new Set())}
        onClaimSelected={handleBatchClaimCases}
        onRemoveSelected={async (accs) => {
          await handleBatchDeleteCases(accs);
          setSelectedAccessions(new Set());
        }}
        onBatchStatusChange={handleBatchStatus}
        currentUserId={currentUserId ?? undefined}
      />

      {/* All Worklist Modals (Report, Manual Case, Edit, Merge, Delete) */}
      <WorklistModals
        selectedReportStudy={selectedReportStudy}
        onCloseReportModal={() => setSelectedReportStudy(null)}
        onReportSaved={(updated) => {
          setCases((prev: PacsStudyResult[]) =>
            prev.map((c) => (c.accessionNumber === updated.accessionNumber ? { ...c, ...updated } : c))
          );
        }}
        isManualModalOpen={isManualModalOpen}
        onCloseManualModal={() => setIsManualModalOpen(false)}
        onCaseCreated={(newCase, openInModal) => {
          setCases((prev: PacsStudyResult[]) => [newCase, ...prev]);
          setTotalCount((t: number) => t + 1);
          if (openInModal) setSelectedReportStudy(newCase);
        }}
        editingStudy={editingStudy}
        onCloseEditModal={() => setEditingStudy(null)}
        onPatientUpdated={(updatedStudy) => {
          setCases((prev: PacsStudyResult[]) =>
            prev.map((c) =>
              c.accessionNumber.toUpperCase() === updatedStudy.accessionNumber.toUpperCase() ||
              (c.studyId && c.studyId === updatedStudy.studyId) ? { ...c, ...updatedStudy } : c
            )
          );
        }}
        mergeStudy={mergeStudy}
        onCloseMergeModal={() => setMergeStudy(null)}
        onMergeSuccess={() => handleReset()}
        deletingStudy={deletingStudy}
        onCloseDeleteModal={() => setDeletingStudy(null)}
        onConfirmDelete={handleConfirmDelete}
        pendingModalStudy={pendingModalStudy}
        onClosePendingModal={() => setPendingModalStudy(null)}
        onPendingSaved={() => fetchCases()}
        currentUserId={currentUserId}
        onClaimCase={handleClaimCase}
      />
    </div>
  );
}
