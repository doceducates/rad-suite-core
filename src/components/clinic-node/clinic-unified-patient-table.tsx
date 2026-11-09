'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RefreshCw, HardDrive } from 'lucide-react';
import { notify } from '@/services/notification.service';
import type { LocalResidentStudy, ClinicActionType } from '@/services/clinic-node.service';
import { ClinicPatientRow, type UnifiedPatientStudy } from './clinic-patient-row';
import { ClinicPatientFilters } from './clinic-patient-filters';

interface ClinicUnifiedPatientTableProps {
  localStudies?: LocalResidentStudy[];
  onAction?: (action: ClinicActionType, payload?: any) => Promise<void>;
  onRefreshNode?: () => void;
  loadingNode?: boolean;
}

export function ClinicUnifiedPatientTable({
  localStudies = [],
  onAction,
  onRefreshNode,
  loadingNode = false,
}: ClinicUnifiedPatientTableProps) {
  const [studies, setStudies] = useState<UnifiedPatientStudy[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [search, setSearch] = useState('');
  const [modality, setModality] = useState('ALL');
  const [datePreset, setDatePreset] = useState<'today' | 'yesterday' | '48h' | '7d' | 'all'>('today');
  const [stageFilter, setStageFilter] = useState<'all' | 'sandbox' | 's3' | 'pacs'>('all');
  const [pullAccInput, setPullAccInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [pullingAcc, setPullingAcc] = useState<string | null>(null);
  const [uploadingAcc, setUploadingAcc] = useState<string | null>(null);
  const [purgingAcc, setPurgingAcc] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  // Local sandbox index map for fast enrichment (sizeMb, local presence)
  const localMap = useMemo(() => {
    const map = new Map<string, LocalResidentStudy>();
    for (const ls of localStudies) {
      if (ls.accession) map.set(ls.accession.toUpperCase().trim(), ls);
    }
    return map;
  }, [localStudies]);

  const totalSandboxSizeMb = useMemo(() => {
    return localStudies.reduce((acc, st) => acc + (st.sizeMb || 0), 0);
  }, [localStudies]);

  const unsyncedSandboxCount = useMemo(() => {
    return localStudies.filter((s) => !s.isSyncedToS3 && s.state !== 'synced').length;
  }, [localStudies]);

  const fetchPatients = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (modality !== 'ALL') params.set('modality', modality);
      if (datePreset !== 'all') params.set('datePreset', datePreset);
      if (stageFilter !== 'all') params.set('location', stageFilter);
      params.set('limit', '50');

      const res = await fetch(`/api/pacs/hospital-query?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.studies)) {
          const enriched = data.studies.map((st: any): UnifiedPatientStudy => {
            const accClean = (st.accessionNumber || '').toUpperCase().trim();
            const localMatch = localMap.get(accClean);
            return {
              id: st.id,
              patientName: st.patientName || localMatch?.patientName || 'PATIENT',
              patientId: st.patientId || localMatch?.patientId || '',
              patientMrn: st.patientMrn || st.patientId,
              accessionNumber: st.accessionNumber || localMatch?.accession || '',
              studyDate: st.studyDate || localMatch?.studyDate || '',
              studyTime: st.studyTime || localMatch?.studyTime || '',
              modality: st.modality || localMatch?.modality || 'MR',
              studyDescription: st.studyDescription || localMatch?.studyDescription || '',
              numInstances: localMatch?.sliceCount || st.numInstances || 0,
              numSeries: localMatch?.seriesCount || st.numSeries || 1,
              s3Status: localMatch?.isSyncedToS3 ? 'synced' : (localMatch?.state || st.s3Status || 'not_uploaded'),
              studyInstanceUid: st.studyInstanceUid,
              location: localMatch ? 'sandbox' : st.location,
              hasLocalSeries: Boolean(localMatch) || Boolean(st.hasLocalSeries),
              sizeMb: localMatch?.sizeMb,
            };
          });
          setStudies(enriched);
          setTotalCount(data.total ?? enriched.length);
        }
      }
    } catch {
      notify.error('Failed querying patients from clinic index');
    } finally {
      setLoading(false);
    }
  }, [search, modality, datePreset, stageFilter, localMap]);

  useEffect(() => {
    fetchPatients();
  }, [fetchPatients]);

  const handlePullStudy = async (studyOrAcc: UnifiedPatientStudy | string, mod = 'MR') => {
    const acc = typeof studyOrAcc === 'string' ? studyOrAcc.trim() : studyOrAcc.accessionNumber;
    const studyMod = typeof studyOrAcc === 'string' ? mod : (studyOrAcc.modality || mod);
    if (!acc) return;

    setPullingAcc(acc);
    try {
      const res = await fetch('/api/pacs/hospital-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accession: acc, modality: studyMod }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`C-GET pull triggered on Clinic PC for ${acc}.`);
        setPullAccInput('');
        if (onRefreshNode) onRefreshNode();
        await fetchPatients();
      } else {
        throw new Error(data.error || 'Failed pulling study from PACS');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error pulling study from PACS');
    } finally {
      setPullingAcc(null);
    }
  };

  const handleUploadStudy = async (study: UnifiedPatientStudy) => {
    setUploadingAcc(study.accessionNumber);
    try {
      const res = await fetch('/api/pacs/bulk-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessions: [study.accessionNumber] }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Study ${study.accessionNumber} queued for S3 upload.`);
        if (onRefreshNode) onRefreshNode();
        await fetchPatients();
      } else {
        throw new Error(data.error || 'Failed queueing S3 upload');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error queueing S3 upload');
    } finally {
      setUploadingAcc(null);
    }
  };

  const handlePurgeStudy = async (accession: string) => {
    if (!onAction) return;
    setPurgingAcc(accession);
    try {
      await onAction('purge-local-study', { accession });
      notify.success(`Study ${accession} purged from Medical Sandbox.`);
      if (onRefreshNode) onRefreshNode();
      await fetchPatients();
    } catch (err: any) {
      notify.error(err.message || 'Failed purging local study');
    } finally {
      setPurgingAcc(null);
    }
  };

  const handleSyncAllSandbox = async () => {
    const unsynced = localStudies
      .filter((s) => !s.isSyncedToS3 && s.state !== 'synced')
      .map((s) => s.accession);

    if (unsynced.length === 0) {
      notify.info('All resident sandbox studies are already synced to S3.');
      return;
    }

    setSyncingAll(true);
    try {
      const res = await fetch('/api/pacs/bulk-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessions: unsynced }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Queued ${unsynced.length} studies for S3 upload.`);
        if (onRefreshNode) onRefreshNode();
        await fetchPatients();
      } else {
        throw new Error(data.error || 'Failed queueing batch sync');
      }
    } catch (err: any) {
      notify.error(err.message || 'Failed queueing batch sync');
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <div className="space-y-3.5 text-xs font-sans">
      <ClinicPatientFilters
        search={search}
        setSearch={setSearch}
        modality={modality}
        setModality={setModality}
        datePreset={datePreset}
        setDatePreset={setDatePreset}
        stageFilter={stageFilter}
        setStageFilter={setStageFilter}
        pullAccInput={pullAccInput}
        setPullAccInput={setPullAccInput}
        isPulling={pullingAcc !== null}
        onPullStudy={(acc) => handlePullStudy(acc)}
        onRefresh={() => {
          fetchPatients();
          if (onRefreshNode) onRefreshNode();
        }}
        loading={loading || loadingNode}
        unsyncedCount={unsyncedSandboxCount}
        onSyncAll={handleSyncAllSandbox}
        syncingAll={syncingAll}
      />

      {/* Single Patient & Storage Table Container */}
      <div className="p-4 rounded-2xl border border-border/70 bg-card shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>
            Found <strong className="text-foreground">{totalCount}</strong> patient studies
          </span>
          <span className="font-mono text-[11px] flex items-center gap-2">
            <HardDrive className="w-3.5 h-3.5 text-primary" />
            <span>Sandbox Disk: <strong>{localStudies.length}</strong> cases ({Math.round(totalSandboxSizeMb)} MB)</span>
          </span>
        </div>

        <div className="border border-border/60 rounded-xl overflow-hidden max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-container/70 border-b border-border text-[11px] font-semibold text-muted-foreground sticky top-0 backdrop-blur-xs">
              <tr>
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
              {loading && studies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Querying patients across PACS scanner &amp; clinic sandbox...
                  </td>
                </tr>
              ) : studies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    No studies found matching the selected filter criteria.
                  </td>
                </tr>
              ) : (
                studies.map((st) => (
                  <ClinicPatientRow
                    key={`${st.id}_${st.accessionNumber}`}
                    study={st}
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
      </div>
    </div>
  );
}
