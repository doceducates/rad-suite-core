'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import type { PacsStudyResult } from '@/types/pacs';
import type { AdvancedFilterValues } from '@/components/worklist/worklist-advanced-drawer';
import {
  defaultAdvancedFilters,
  normalizeLegacyRows,
  buildWorklistQueryParams,
  buildHmisSyncPayload,
  isPlainFilterObject,
  executeClaimCase,
  executeBatchClaim,
  executeReleaseCase,
  executeStatusChange,
  executeTrackCase,
  executeBatchDelete,
} from './worklist-case-utils';
import { useWorklistFilterPersistence } from './use-worklist-filter-persistence';
import { notify } from '@/services/notification.service';

export { normalizeLegacyRows };

export interface WorklistStats {
  total: number;
  statCount: number;
  draftCount: number;
  finalCount: number;
  prelimCount: number;
  myCount?: number;
  unassignedCount?: number;
  hmisCount?: number;
  erCount?: number;
  opdCount?: number;
  wardCount?: number;
  filmChargesHiddenCount?: number;
}

export function useWorklistCases(initialCases: PacsStudyResult[] = [], initialTotal = 0, initialStats?: WorklistStats) {
  const [cases, setCases] = useState<PacsStudyResult[]>(initialCases);
  const [totalCount, setTotalCount] = useState<number>(initialTotal);
  const [stats, setStats] = useState<WorklistStats | undefined>(initialStats);
  const [loading, setLoading] = useState(false);
  const [syncingHmis, setSyncingHmis] = useState(false);
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const searchParams = useSearchParams();
  const tabParam = searchParams?.get('tab');
  const validTabs = ['proceeded', 'all', 'tracking', 'published', 'tat', 'archive', 'hmis', 'unassigned', 'discrepancy'];
  const initialTab = validTabs.includes(tabParam || '') ? tabParam : 'proceeded';
  const [tabFilter, setTabFilter] = useState<any>(initialTab);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [departmentFilter, setDepartmentFilter] = useState<'all' | 'er' | 'opd' | 'ward'>('all');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalityFilter, setModalityFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [showFilmCharges, setShowFilmCharges] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedFilterValues>(defaultAdvancedFilters);

  const [sortField, setSortField] = useState<string>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const { clearSavedWorklistFilters } = useWorklistFilterPersistence({
    tabParam, validTabs, tabFilter, setTabFilter,
    departmentFilter, setDepartmentFilter, statusFilter, setStatusFilter,
    modalityFilter, setModalityFilter, priorityFilter, setPriorityFilter,
    sourceFilter, setSourceFilter, showFilmCharges, setShowFilmCharges,
    advancedFilters, setAdvancedFilters, pageSize, setPageSize,
    sortField, setSortField, sortDirection, setSortDirection,
  });

  const autoSyncedRef = useRef(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => { if (d?.user?.id) setCurrentUserId(d.user.id); })
      .catch(() => {});
  }, []);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  const fetchCases = useCallback(async () => {
    setLoading(true);
    try {
      const params = buildWorklistQueryParams({
        searchQuery,
        statusFilter,
        modalityFilter,
        priorityFilter,
        sourceFilter,
        departmentFilter,
        advancedFilters,
        tabFilter,
        sortField,
        sortDirection,
        pageSize,
        currentPage,
        showFilmCharges,
      });

      const res = await fetch(`/api/worklist?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setCases(data.cases || []);
          setTotalCount(data.total || 0);
          if (data.stats) setStats(data.stats);
        }
      }
    } catch (err) {
      console.error('[WORKLIST_QUERY_ERR]', err);
    } finally {
      setLoading(false);
    }
  }, [searchQuery, statusFilter, modalityFilter, priorityFilter, sourceFilter, showFilmCharges, departmentFilter, advancedFilters, tabFilter, pageSize, currentPage, sortField, sortDirection]);

  useEffect(() => {
    const timer = setTimeout(() => { fetchCases(); }, 250);
    return () => clearTimeout(timer);
  }, [fetchCases]);

  const handleSyncHmis = useCallback(async (customFilters?: Record<string, any> | unknown) => {
    setSyncingHmis(true);
    try {
      const safeFilters = isPlainFilterObject(customFilters) ? customFilters : undefined;
      const syncBody = buildHmisSyncPayload({
        modalityFilter,
        departmentFilter,
        dateRange: advancedFilters.dateRange,
        startDate: advancedFilters.dateFrom,
        endDate: advancedFilters.dateTo,
        searchQuery,
      }, safeFilters);

      const res = await fetch('/api/hmis/sync-worklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(syncBody),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await fetchCases();
      }
    } catch (err: any) {
      console.error('[HMIS_SYNC_ERR]', err);
    } finally {
      setSyncingHmis(false);
    }
  }, [modalityFilter, departmentFilter, advancedFilters.dateRange, advancedFilters.dateFrom, advancedFilters.dateTo, searchQuery, fetchCases]);

  // Non-blocking auto-sync on mount ONLY when explicitly enabled by user
  useEffect(() => {
    if (!autoSyncEnabled) return;
    if (autoSyncedRef.current) return;
    autoSyncedRef.current = true;

    fetch('/api/hmis/status')
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && data?.online && (Number(data.activeSessions) === 0 || data.activeSessions === undefined)) {
          handleSyncHmis();
        }
      })
      .catch(() => {});
  }, [autoSyncEnabled, handleSyncHmis]);

  const handleClaimCase = async (accessionNumber: string) => {
    const res = await executeClaimCase(accessionNumber);
    if (res.success && res.claim) {
      setCases((prev) =>
        prev.map((c) =>
          c.accessionNumber === accessionNumber
            ? {
                ...c,
                assignedRadiologistId: res.claim.assignedRadiologistId ?? c.assignedRadiologistId,
                assignedRadiologistName: res.claim.assignedRadiologistName ?? c.assignedRadiologistName,
                claimedAt: res.claim.claimedAt ?? new Date().toISOString(),
              }
            : c
        )
      );
    } else {
      if (res.code === 'GOOGLE_DRIVE_REQUIRED') {
        notify.warning('Personal Google Drive connection is required for saving cases. Please connect Google Drive in Settings.');
      } else {
        notify.error(res.error || 'Failed to claim case');
      }
    }
  };

  const handleBatchClaimCases = async (accessionNumbers: string[]) => {
    if (!accessionNumbers.length) return;
    const res = await executeBatchClaim(accessionNumbers);
    if (res.success && res.claimed.length > 0) {
      const claimMap = new Map(res.claimed.map((cl: any) => [cl.accessionNumber, cl]));
      setCases((prev) =>
        prev.map((c) => {
          const cl = claimMap.get(c.accessionNumber);
          if (!cl) return c;
          return {
            ...c,
            assignedRadiologistId: cl.assignedRadiologistId ?? c.assignedRadiologistId,
            assignedRadiologistName: cl.assignedRadiologistName ?? c.assignedRadiologistName,
            claimedAt: cl.claimedAt ?? new Date().toISOString(),
          };
        })
      );
    }
    if (res.conflicts && res.conflicts.length > 0) {
      notify.warning(`${res.claimed.length} cases claimed. ${res.conflicts.length} cases were locked by another radiologist.`);
    } else if (!res.success) {
      notify.error(res.error || 'Failed to batch claim cases');
    }
    return res;
  };

  const handleReleaseCase = async (accessionNumber: string) => {
    const res = await executeReleaseCase(accessionNumber);
    if (!res.success) { notify.error(res.error || 'Failed to release case'); return; }
    const releasedAccs = res.releasedAccessions || [accessionNumber];
    const releasedSet = new Set(releasedAccs.map((a: string) => a.toLowerCase()));
    notify.info(releasedAccs.length > 1
      ? `Patient unassigned: ${releasedAccs.length} companion studies released to pool.`
      : `Case ${accessionNumber} released back to worklist pool.`);
    setCases((prev) => prev.map((c) =>
      releasedSet.has(c.accessionNumber.toLowerCase())
        ? { ...c, assignedRadiologistId: null, assignedRadiologistName: null, claimedAt: null } : c
    ));
  };

  const handleStatusChange = async (reportId?: string, studyId?: string, newStatus?: string, accessionNumber?: string) => {
    if (!newStatus) return;
    setUpdatingId(studyId || accessionNumber || 'updating');
    const res = await executeStatusChange(reportId, studyId, newStatus, accessionNumber);
    if (res.success) {
      setCases((prev) =>
        prev.map((c) => {
          const isMatch = (studyId && c.studyId === studyId) || (accessionNumber && c.accessionNumber === accessionNumber);
          return isMatch ? { ...c, status: newStatus as any, reportId: res.reportId || c.reportId } : c;
        })
      );
    } else {
      notify.error(res.error || 'Failed updating report status.');
    }
    setUpdatingId(null);
  };

  const handleTrackCase = async (accessionNumber: string) => {
    setTrackingId(accessionNumber);
    const res = await executeTrackCase(accessionNumber);
    if (res.success && res.tracking) {
      setCases((prev) =>
        prev.map((c) =>
          c.accessionNumber.toLowerCase() === accessionNumber.toLowerCase()
            ? {
                ...c,
                hmisStatus: res.tracking.hmisStatus,
                hmisLastCheckedAt: res.tracking.checkedAt,
                hmisMilestonesJson: JSON.stringify(res.tracking.milestones),
              }
            : c
        )
      );
    }
    setTrackingId(null);
  };

  const handleReset = () => {
    clearSavedWorklistFilters();
    setSearchQuery('');
    setStatusFilter('all');
    setDepartmentFilter('all');
    modalityFilter !== 'all' && setModalityFilter('all');
    priorityFilter !== 'all' && setPriorityFilter('all');
    sourceFilter !== 'all' && setSourceFilter('all');
    setTabFilter('all');
    setSortField('date');
    setSortDirection('desc');
    setAdvancedFilters(defaultAdvancedFilters);
    setCurrentPage(1);
  };

  const handleBatchDeleteCases = async (accessionNumbers: string[]) => {
    const res = await executeBatchDelete(accessionNumbers, { preserveReported: true, unassignedOnly: false });
    if (res.success) {
      const deletedSet = new Set(accessionNumbers.map((a) => a.toUpperCase()));
      setCases((prev) => prev.filter((c) => !deletedSet.has(c.accessionNumber.toUpperCase())));
      setTotalCount((t) => Math.max(0, t - (res.deletedCount || 0)));
      const msg = (res.skippedCount ?? 0) > 0
        ? `Removed ${res.deletedCount} cases (${res.skippedCount} protected cases kept)`
        : `Removed ${res.deletedCount} cases from index`;
      notify.success(msg);
    } else {
      notify.error(res.error || 'Failed to remove cases from index');
    }
    return res;
  };

  return {
    cases, setCases, totalCount, setTotalCount, stats, loading, syncingHmis,
    trackingId, updatingId, currentUserId, tabFilter, setTabFilter,
    departmentFilter, setDepartmentFilter, searchQuery, setSearchQuery,
    statusFilter, setStatusFilter, modalityFilter, setModalityFilter,
    priorityFilter, setPriorityFilter, sourceFilter, setSourceFilter,
    showFilmCharges, setShowFilmCharges, advancedFilters, setAdvancedFilters,
    sortField, sortDirection, handleSort, currentPage, setCurrentPage,
    pageSize, setPageSize, fetchCases, handleClaimCase, handleBatchClaimCases,
    handleReleaseCase, handleStatusChange, handleTrackCase, handleSyncHmis,
    handleReset, handleBatchDeleteCases, autoSyncEnabled, setAutoSyncEnabled,
  };
}
