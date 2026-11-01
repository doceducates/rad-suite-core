import type { PacsStudyResult } from '@/types/pacs';
import type { AdvancedFilterValues } from '@/components/worklist/worklist-advanced-drawer';

export const defaultAdvancedFilters: AdvancedFilterValues = {
  dateRange: 'shift', // Default to last 48 hours (active shift)
  dateFrom: '',
  dateTo: '',
  bodyPart: 'all',
  gender: 'all',
  source: 'all',
  sortBy: 'date_desc',
  criticalOnly: false,
  imagesReadyOnly: false,
};

export function normalizeLegacyRows(rows?: any[]): PacsStudyResult[] {
  if (!rows || rows.length === 0) return [];
  return rows.map((r) => ({
    accessionNumber: r.study?.accessionNumber,
    patientName: r.patient?.fullName,
    patientMrn: r.patient?.mrNumber,
    patientId: r.patient?.mrNumber,
    age: r.patient?.age ?? 0,
    gender: r.patient?.gender || 'Male',
    dateOfBirth: r.patient?.dob,
    modality: r.study?.modality || 'CT',
    studyDescription: r.study?.scanType || 'Study',
    studyDate: r.study?.scheduledAt ? new Date(r.study.scheduledAt).toISOString() : new Date().toISOString(),
    studyTime: r.study?.scheduledAt ? new Date(r.study.scheduledAt).toTimeString().slice(0, 8) : undefined,
    numSeries: 1,
    numInstances: 1,
    pacsServerAe: 'DATABASE',
    studyInstanceUid: r.study?.id,
    source: 'worklist' as const,
    status: (r.report?.status || 'draft') as any,
    priority: (r.study?.priority || 'routine') as any,
    reportId: r.report?.id,
    studyId: r.study?.id,
    criticalFinding: Boolean(r.report?.criticalFinding),
  }));
}

export interface WorklistQueryParamsInput {
  searchQuery: string;
  statusFilter: string;
  modalityFilter: string;
  priorityFilter: string;
  sourceFilter: string;
  departmentFilter: string;
  advancedFilters: AdvancedFilterValues;
  tabFilter: string;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  pageSize: number;
  currentPage: number;
  showFilmCharges?: boolean;
}

export function buildWorklistQueryParams(input: WorklistQueryParamsInput): URLSearchParams {
  const params = new URLSearchParams();
  if (input.searchQuery.trim()) params.set('query', input.searchQuery.trim());
  if (input.statusFilter !== 'all') params.set('status', input.statusFilter);
  if (input.modalityFilter !== 'all') params.set('modality', input.modalityFilter);
  if (input.priorityFilter !== 'all') params.set('priority', input.priorityFilter);

  // Film charges default: hidden unless toggled on
  if (input.showFilmCharges) {
    params.set('hideFilmCharges', 'false');
  } else {
    params.set('hideFilmCharges', 'true');
  }

  const effectiveSource = input.advancedFilters.source !== 'all' ? input.advancedFilters.source : input.sourceFilter;
  if (effectiveSource !== 'all') params.set('source', effectiveSource);

  if (input.advancedFilters.dateRange) params.set('dateRange', input.advancedFilters.dateRange);
  if (input.advancedFilters.dateFrom) params.set('dateFrom', input.advancedFilters.dateFrom);
  if (input.advancedFilters.dateTo) params.set('dateTo', input.advancedFilters.dateTo);
  if (input.advancedFilters.bodyPart !== 'all') params.set('bodyPart', input.advancedFilters.bodyPart);
  if (input.advancedFilters.gender !== 'all') params.set('gender', input.advancedFilters.gender);
  if (input.advancedFilters.criticalOnly) params.set('criticalOnly', 'true');
  if (input.advancedFilters.imagesReadyOnly) params.set('imagesReadyOnly', 'true');

  const sortMap: Record<string, string> = {
    date: input.sortDirection === 'asc' ? 'date_asc' : 'date_desc',
    accession: input.sortDirection === 'asc' ? 'accession_asc' : 'accession_desc',
    patient: input.sortDirection === 'asc' ? 'patient_name_asc' : 'patient_name_desc',
    modality: input.sortDirection === 'asc' ? 'modality_asc' : 'modality_desc',
    status: input.sortDirection === 'asc' ? 'status_asc' : 'status_desc',
    source: input.sortDirection === 'asc' ? 'source_asc' : 'source_desc',
    priority: input.sortDirection === 'asc' ? 'priority_asc' : 'priority_desc',
  };
  const effectiveSortBy = sortMap[input.sortField] || input.advancedFilters.sortBy;
  if (effectiveSortBy && effectiveSortBy !== 'date_desc') {
    params.set('sortBy', effectiveSortBy);
  }

  if (input.departmentFilter !== 'all') params.set('department', input.departmentFilter);
  if (input.tabFilter === 'my_cases') params.set('assignedTo', 'me');
  if (input.tabFilter === 'unassigned') params.set('assignedTo', 'unassigned');
  if (input.tabFilter === 'discrepancy') params.set('discrepancyOnly', 'true');
  if (input.tabFilter === 'hmis') params.set('hmisOnly', 'true');
  if (input.tabFilter === 'archive') {
    params.set('dateRange', 'all');
  }

  params.set('limit', String(input.pageSize));
  params.set('page', String(input.currentPage));

  return params;
}

export function isPlainFilterObject(obj: unknown): obj is Record<string, any> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (
    'nativeEvent' in obj ||
    'target' in obj ||
    'currentTarget' in obj ||
    'preventDefault' in obj ||
    'stopPropagation' in obj ||
    '_reactName' in obj ||
    'nodeType' in obj
  ) {
    return false;
  }
  const proto = Object.getPrototypeOf(obj);
  return proto === Object.prototype || proto === null;
}

export function buildHmisSyncPayload(
  options: {
    modalityFilter: string;
    departmentFilter: string;
    dateRange?: string;
    startDate?: string;
    endDate?: string;
    searchQuery?: string;
  },
  customFilters?: Record<string, any> | unknown
): Record<string, any> {
  const safeCustomFilters = isPlainFilterObject(customFilters)
    ? Object.fromEntries(
        Object.entries(customFilters).filter(([_, v]) =>
          v !== null && v !== undefined &&
          (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ||
          (Array.isArray(v) && v.every((i) => typeof i === 'string' || typeof i === 'number')))
        )
      )
    : {};

  const now = new Date();
  const toYmd = (offsetDays: number = 0) =>
    new Date(now.getTime() - offsetDays * 86400000).toISOString().split('T')[0];

  const syncBody: Record<string, any> = {
    perPage: 50,
    fetchAllPages: true,
    maxPages: 5,
    ...safeCustomFilters,
  };
  if (options.modalityFilter !== 'all') syncBody.modality = options.modalityFilter;
  if (options.departmentFilter !== 'all') syncBody.department = options.departmentFilter;

  // Resolve dates: explicit custom range > preset range (shift=48h, week=7d, month=30d)
  if (options.startDate && options.endDate) {
    syncBody.startDate = options.startDate;
    syncBody.endDate = options.endDate;
  } else if (options.dateRange === 'today') {
    syncBody.startDate = toYmd(0);
    syncBody.endDate = toYmd(0);
  } else if (options.dateRange === 'yesterday') {
    syncBody.startDate = toYmd(1);
    syncBody.endDate = toYmd(1);
  } else if (options.dateRange === 'shift' || options.dateRange === 'recent' || options.dateRange === '48h') {
    syncBody.startDate = toYmd(1); // Covers today and yesterday
    syncBody.endDate = toYmd(0);
  } else if (options.dateRange === 'week' || options.dateRange === '7d') {
    syncBody.startDate = toYmd(7);
    syncBody.endDate = toYmd(0);
  } else if (options.dateRange === 'month' || options.dateRange === '30d' || options.dateRange === 'all') {
    syncBody.startDate = toYmd(30);
    syncBody.endDate = toYmd(0);
  }

  if (options.searchQuery?.trim()) {
    const q = options.searchQuery.trim();
    if (/^\d{13,16}$/.test(q)) syncBody.mrn = q;
    else if (/^\d{8,12}$/.test(q)) syncBody.accession = q;
    else if (/^[a-zA-Z\s.]+$/.test(q)) syncBody.name = q;
    else syncBody.accession = q;

    // Searching specific order: ensure at least 14 days back so older requisitions are covered
    if (!syncBody.startDate || syncBody.startDate > toYmd(14)) {
      syncBody.startDate = toYmd(14);
      syncBody.endDate = toYmd(0);
    }
  }
  return syncBody;
}

// Re-export client API execution actions
export * from './worklist-actions';

