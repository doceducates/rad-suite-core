'use client';

import React from 'react';
import Link from 'next/link';
import { HardDrive, Check, Clock, Folder } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { getModalityColor } from '@/lib/utils';
import type { EnrichedHospitalPacsStudy } from '@/services/pacs-study-enrichment.service';
import { PacsRowActions } from './pacs-table-row-actions';

function formatStudyTime(time?: string | null): string {
  if (!time) return '';
  if (time.includes('T')) {
    try {
      const d = new Date(time);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      }
    } catch {}
  }
  const clean = time.trim().replace(/\..*$/, '');
  const match = clean.match(/^(\d{2}):?(\d{2})/);
  if (match) {
    const h = parseInt(match[1], 10);
    const m = match[2];
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${m} ${ampm}`;
  }
  return clean;
}

function stripHtml(html?: string | null): string {
  if (!html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

interface PacsTableRowProps {
  study: EnrichedHospitalPacsStudy;
  isSelected: boolean;
  onToggleSelect: (accession: string) => void;
  onSingleSync: (accession: string) => void;
  onSinglePull?: (accession: string) => void;
  onStreamAndView: (study: EnrichedHospitalPacsStudy, mode?: 'review' | 'report') => void;
  renderS3StatusBadge?: (status?: string | null) => React.ReactNode;
  canPull?: boolean;
  canUpload?: boolean;
  canDownloadZip?: boolean;
}

export function PacsTableRow({
  study: st,
  isSelected,
  onToggleSelect,
  onSingleSync,
  onSinglePull,
  onStreamAndView,
  renderS3StatusBadge,
  canPull = true,
  canUpload = true,
  canDownloadZip = true,
}: PacsTableRowProps) {
  const isSynced = st.s3Status === 'synced';
  const progress = st.uploadProgress;
  const cleanImpression = stripHtml(st.impression);
  const formattedTime = formatStudyTime(st.studyTime);

  return (
    <tr
      className={`transition-colors hover:bg-surface-container/40 ${
        isSelected ? 'bg-primary/5 dark:bg-primary/10' : ''
      }`}
    >
      {/* Checkbox */}
      <td className="py-2.5 px-3 text-center">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(st.accessionNumber)}
          className="rounded border-border text-primary focus:ring-primary cursor-pointer w-3.5 h-3.5"
        />
      </td>

      {/* Patient & Identifiers (Consolidated Column like Hospital Worklist) */}
      <td className="py-2.5 px-3 min-w-[210px]">
        <div className="flex flex-col gap-1">
          {/* Top Line: Clickable Patient Name with 1-click Copy */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <Link
              href={`/workspace/${encodeURIComponent(st.accessionNumber)}`}
              className="font-bold text-foreground hover:text-primary transition-colors hover:underline text-[13px] font-headline"
            >
              {st.patientName || 'PATIENT'}
            </Link>
            <CopyButton
              text={st.patientName || 'PATIENT'}
              label="Patient Name"
              size="xs"
            />
          </div>

          {/* Bottom Line: MRN and Accession with mono font and copy buttons */}
          <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-muted-foreground">
            <div className="flex items-center gap-1">
              <span>MRN:</span>
              <span className="text-foreground">{st.patientMrn || st.patientId || '—'}</span>
              {(st.patientMrn || st.patientId) && (
                <CopyButton text={st.patientMrn || st.patientId || ''} label="MRN" size="xs" />
              )}
            </div>
            <span>•</span>
            <div className="flex items-center gap-1">
              <span>ACC:</span>
              <span className="text-primary font-bold">{st.accessionNumber}</span>
              <CopyButton text={st.accessionNumber} label="Accession" size="xs" />
            </div>
          </div>
        </div>
      </td>

      {/* Modality */}
      <td className="py-2.5 px-3">
        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold font-mono ${getModalityColor(st.modality)}`}>
          {st.modality || 'MR'}
        </span>
      </td>

      {/* Study Description */}
      <td className="py-2.5 px-3 text-foreground">
        <div
          className="truncate max-w-[180px]"
          title={st.studyDescription || `${st.modality || 'MR'} Study`}
        >
          {st.studyDescription || `${st.modality || 'MR'} Study`}
        </div>
      </td>

      {/* Series & Slices with Live Two-Stage Progress */}
      <td className="py-2.5 px-3 whitespace-nowrap">
        <div className="flex flex-col gap-0.5">
          <span className="text-foreground font-mono font-medium text-[11px]">
            {st.numInstances && st.numInstances > 1 ? (
              `${st.numSeries && st.numSeries > 1 ? `${st.numSeries} Ser • ` : ''}${st.numInstances} Slices`
            ) : st.numSeries && st.numSeries > 1 ? (
              `${st.numSeries} Series`
            ) : isSynced ? (
              'Study Complete'
            ) : (
              'PACS Study'
            )}
          </span>

          {/* Stage 1: PACS -> Node Medical Sandbox (Copying) */}
          {(st.pipelineStage === 'downloading' || st.downloadProgress) && (
            <div className="w-28 space-y-0.5" title="Stage 1: Copying from Hospital PACS into Node Medical Sandbox">
              <div className="flex justify-between text-[9px] text-sky-500 font-mono font-semibold">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-ping" />
                  PACS ➔ Node
                </span>
                <span>{st.downloadProgress ? `${st.downloadProgress.percent}%` : 'Pulling...'}</span>
              </div>
              <div className="w-full h-1.5 bg-sky-500/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-500 rounded-full transition-all duration-300"
                  style={{ width: `${st.downloadProgress?.percent ?? 40}%` }}
                />
              </div>
            </div>
          )}

          {/* Stage 2: Node Sandbox -> Cloud S3 (Uploading) */}
          {!(st.pipelineStage === 'downloading' || st.downloadProgress) && (st.pipelineStage === 'uploading' || progress) && (
            <div className="w-28 space-y-0.5" title="Stage 2: Uploading from Node Medical Sandbox to Cloud S3 Storage">
              <div className="flex justify-between text-[9px] text-amber-500 font-mono font-semibold">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                  Node ➔ S3
                </span>
                <span>{progress ? `${progress.percent}%` : 'Uploading...'}</span>
              </div>
              <div className="w-full h-1.5 bg-amber-500/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all duration-300"
                  style={{ width: `${progress?.percent ?? 30}%` }}
                />
              </div>
            </div>
          )}

          {/* Static Status Badges across the 4 Storage Tiers */}
          {!(st.pipelineStage === 'downloading' || st.downloadProgress) &&
           !(st.pipelineStage === 'uploading' || progress) && (
            isSynced || st.pipelineStage === 'synced' ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium" title="Tier 4: Archived in S3 Cold Storage">
                <img src="/cloud_s3_coldstorage.svg" alt="S3" className="w-3.5 h-3.5 shrink-0 dark:invert" />
                <span>{st.numInstances && st.numInstances > 1 ? `${st.numInstances} Slices Synced` : 'In S3 Cold Storage'}</span>
              </span>
            ) : st.isHotStaged || st.pipelineStage === 'hot_staged' ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] text-purple-600 dark:text-purple-400 font-medium" title="Tier 3: Staged in VPS NVMe Hot Storage (Ready to Read)">
                <img src="/vps_hotstorage.svg" alt="VPS" className="w-3.5 h-3.5 shrink-0 dark:invert" />
                <span>In VPS Hot Storage</span>
              </span>
            ) : st.pipelineStage === 'in_sandbox' || st.s3Status === 'in_sandbox' || st.s3Status === 'local_only' ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] text-sky-500 font-medium" title="Tier 1: Pre-cached in Clinic Medical Sandbox SSD">
                <img src="/medical_sandbox.svg" alt="Sandbox" className="w-3.5 h-3.5 shrink-0 dark:invert" />
                <span>In Medical Sandbox</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-600 dark:text-amber-400 font-medium" title="Hospital PACS: Available on core hospital PACS archive">
                <img src="/pacs_storage.svg" alt="PACS" className="w-3.5 h-3.5 shrink-0 dark:invert" />
                <span>On Hospital PACS</span>
              </span>
            )
          )}
        </div>
      </td>

      {/* Clinical Impression / Diagnosis */}
      <td className="py-2.5 px-3">
        {cleanImpression ? (
          <div className="max-w-[180px] space-y-0.5" title={cleanImpression}>
            <p className="truncate text-foreground font-medium text-[11px]">
              {cleanImpression}
            </p>
            {st.reportStatus && (
              <span className={`inline-block text-[9px] px-1.5 py-0.2 rounded font-semibold uppercase tracking-wider ${
                st.reportStatus === 'final'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}>
                {st.reportStatus}
              </span>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground/50 text-[11px] italic">No report</span>
        )}
      </td>

      {/* Study Date & Time */}
      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
        <div className="flex flex-col">
          <span className="text-foreground">
            {st.studyDate && st.studyDate.length >= 8
              ? `${st.studyDate.slice(0, 4)}-${st.studyDate.slice(4, 6)}-${st.studyDate.slice(6, 8)}`
              : st.studyDate || '—'}
          </span>
          {formattedTime ? (
            <span className="text-muted-foreground text-[10px] flex items-center gap-1 font-sans">
              <Clock className="w-2.5 h-2.5 text-muted-foreground/70 shrink-0" />
              <span>{formattedTime}</span>
            </span>
          ) : null}
        </div>
      </td>

      {/* Actions */}
      <td className="py-2.5 px-3 text-right whitespace-nowrap">
        <PacsRowActions
          study={st}
          isSynced={isSynced}
          onSingleSync={onSingleSync}
          onSinglePull={onSinglePull}
          onStreamAndView={onStreamAndView}
          canPull={canPull}
          canUpload={canUpload}
          canDownloadZip={canDownloadZip}
        />
      </td>
    </tr>
  );
}
