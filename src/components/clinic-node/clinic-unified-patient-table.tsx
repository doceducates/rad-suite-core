'use client';

import React, { useMemo } from 'react';
import { RefreshCw, HardDrive } from 'lucide-react';
import { TablePagination } from '@/components/ui/table-pagination';
import type { LocalResidentStudy, ClinicActionType } from '@/services/clinic-node.service';
import { ClinicPatientRow } from './clinic-patient-row';
import { ClinicPatientFilters } from './clinic-patient-filters';
import { ClinicBatchActionsBar } from './clinic-batch-actions-bar';
import { useClinicPatientCatalog } from './use-clinic-patient-catalog';

interface ClinicUnifiedPatientTableProps {
  localStudies?: LocalResidentStudy[];
  syncedStudies?: any[];
  onAction?: (action: ClinicActionType, payload?: any) => Promise<void>;
  onRefreshNode?: () => void;
  loadingNode?: boolean;
}

export function ClinicUnifiedPatientTable({
  localStudies = [],
  syncedStudies = [],
  onAction,
  onRefreshNode,
  loadingNode = false,
}: ClinicUnifiedPatientTableProps) {
  const {
    allMergedStudies,
    filteredStudies,
    paginatedStudies,
    totalPages,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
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
    selectedAccessions,
    setSelectedAccessions,
    isQueryingScanner,
    pullingAcc,
    uploadingAcc,
    purgingAcc,
    isBatchProcessing,
    handleToggleSelect,
    handleToggleSelectAll,
    handleQueryScanner,
    handlePullStudy,
    handleUploadStudy,
    handlePurgeStudy,
    handleBatchUpload,
    handleBatchPurge,
    handleBatchPull,
    unsyncedSelectedCount,
    localSelectedCount,
    pacsOnlySelectedCount,
  } = useClinicPatientCatalog({
    localStudies,
    syncedStudies,
    onAction,
    onRefreshNode,
  });

  const totalSandboxSizeMb = useMemo(() => {
    return localStudies.reduce((acc, st) => acc + (st.sizeMb || 0), 0);
  }, [localStudies]);

  const unsyncedSandboxCount = useMemo(() => {
    return localStudies.filter((s) => !s.isSyncedToS3 && s.state !== 'synced').length;
  }, [localStudies]);

  const allOnPageSelected = paginatedStudies.length > 0 && paginatedStudies.every((s) => selectedAccessions.has(s.accessionNumber));

  return (
    <div className="space-y-3.5 text-xs font-sans">
      <ClinicPatientFilters
        search={search}
        setSearch={(val) => { setSearch(val); setCurrentPage(1); }}
        modality={modality}
        setModality={(val) => { setModality(val); setCurrentPage(1); }}
        datePreset={datePreset}
        setDatePreset={(val) => { setDatePreset(val); setCurrentPage(1); }}
        stageFilter={stageFilter}
        setStageFilter={(val) => { setStageFilter(val); setCurrentPage(1); }}
        pullAccInput={pullAccInput}
        setPullAccInput={setPullAccInput}
        isPulling={pullingAcc !== null}
        onPullStudy={(acc) => handlePullStudy(acc)}
        onRefresh={() => { if (onRefreshNode) onRefreshNode(); }}
        onQueryScanner={handleQueryScanner}
        loading={loadingNode}
        isQueryingScanner={isQueryingScanner}
        unsyncedCount={unsyncedSandboxCount}
        onSyncAll={() => handleBatchUpload()}
        syncingAll={isBatchProcessing}
      />

      {/* Batch Actions Bar */}
      <ClinicBatchActionsBar
        selectedCount={selectedAccessions.size}
        unsyncedCount={unsyncedSelectedCount}
        localCount={localSelectedCount}
        pacsOnlyCount={pacsOnlySelectedCount}
        onBatchUpload={handleBatchUpload}
        onBatchPurge={handleBatchPurge}
        onBatchPull={handleBatchPull}
        onClearSelection={() => setSelectedAccessions(new Set())}
        isProcessing={isBatchProcessing}
      />

      {/* Single Patient & Storage Table Container */}
      <div className="p-4 rounded-2xl border border-border/70 bg-card shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>
            Showing <strong className="text-foreground">{filteredStudies.length}</strong> of{' '}
            <strong className="text-foreground">{allMergedStudies.length}</strong> managed studies
          </span>
          <span className="font-mono text-[11px] flex items-center gap-2">
            <HardDrive className="w-3.5 h-3.5 text-primary" />
            <span>Sandbox Disk: <strong>{localStudies.length}</strong> cases ({Math.round(totalSandboxSizeMb)} MB)</span>
          </span>
        </div>

        <div className="border border-border/60 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-container/70 border-b border-border text-[11px] font-semibold text-muted-foreground sticky top-0 backdrop-blur-xs">
              <tr>
                <th className="py-2.5 px-3 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={handleToggleSelectAll}
                    className="rounded border-border text-primary focus:ring-primary cursor-pointer w-3.5 h-3.5"
                    title="Select all on this page"
                  />
                </th>
                <th className="py-2.5 px-3">Patient</th>
                <th className="py-2.5 px-3">Modality</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3">Accession</th>
                <th className="py-2.5 px-3">Date / Slices</th>
                <th className="py-2.5 px-3">Storage Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {loadingNode && filteredStudies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Synchronizing Medical Sandbox cases &amp; telemetry...
                  </td>
                </tr>
              ) : paginatedStudies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No studies found matching the selected filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedStudies.map((st) => (
                  <ClinicPatientRow
                    key={`${st.id}_${st.accessionNumber}`}
                    study={st}
                    isSelected={selectedAccessions.has(st.accessionNumber)}
                    onToggleSelect={handleToggleSelect}
                    isPulling={pullingAcc === st.accessionNumber}
                    isUploading={uploadingAcc === st.accessionNumber}
                    isPurging={purgingAcc === st.accessionNumber}
                    onPull={handlePullStudy}
                    onUpload={handleUploadStudy}
                    onPurge={handlePurgeStudy}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={filteredStudies.length}
          itemName="studies"
          sticky={false}
          onPageChange={(page) => setCurrentPage(page)}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
        />
      </div>
    </div>
  );
}
