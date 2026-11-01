'use client';

import React, { useState, useEffect } from 'react';
import { Network, Database, Cloud, Clock, Sliders } from 'lucide-react';
import { ClinicPipelineHeader } from './clinic-pipeline-header';
import { ClinicSaveBar } from './clinic-save-bar';
import { ClinicClusterWatchdogCard } from './clinic-cluster-watchdog-card';
import { ClinicPacsHarvestCard } from './clinic-pacs-harvest-card';
import { ClinicS3SyncCard } from './clinic-s3-sync-card';
import { ClinicScheduleCard } from './clinic-schedule-card';
import type { ClinicNodeTelemetry, ClinicActionType } from '@/services/clinic-node.service';
import type {
  StallWatchdogConfig,
  PeerCooperationConfig,
  ClinicHarvestSchedule,
  ClinicSyncRules,
  ClinicScheduleConfig,
} from '@/services/clinic-node.types';

interface ClinicNodeConfigTabProps {
  telemetry: ClinicNodeTelemetry;
  selectedNodeId: string;
  loading: boolean;
  onAction: (action: ClinicActionType, payload?: any) => Promise<void>;
}

type ConfigSubSection = 'all' | 'cluster' | 'pacs' | 's3' | 'schedule';

export function ClinicNodeConfigTab({
  telemetry,
  selectedNodeId,
  loading,
  onAction,
}: ClinicNodeConfigTabProps) {
  const [subSection, setSubSection] = useState<ConfigSubSection>('all');
  const [savingAll, setSavingAll] = useState(false);

  // Local draft states
  const [draftHarvestSchedule, setDraftHarvestSchedule] = useState<ClinicHarvestSchedule | null>(
    telemetry.harvestSchedule || null
  );
  const [draftSyncRules, setDraftSyncRules] = useState<ClinicSyncRules | undefined>(
    telemetry.syncRules
  );
  const [draftPeer, setDraftPeer] = useState<PeerCooperationConfig | null>(
    telemetry.peerCooperation || null
  );
  const [draftWatchdog, setDraftWatchdog] = useState<StallWatchdogConfig | null>(
    telemetry.stallWatchdog || null
  );
  const [draftSchedule, setDraftSchedule] = useState<ClinicScheduleConfig | null | undefined>(
    telemetry.schedule || null
  );

  // Dirty state tracking
  const isHarvestDirty =
    draftHarvestSchedule !== null &&
    JSON.stringify(draftHarvestSchedule) !== JSON.stringify(telemetry.harvestSchedule || null);

  const isSyncDirty =
    draftSyncRules !== undefined &&
    JSON.stringify(draftSyncRules) !== JSON.stringify(telemetry.syncRules);

  const isClusterDirty =
    (draftPeer !== null &&
      JSON.stringify(draftPeer) !== JSON.stringify(telemetry.peerCooperation || null)) ||
    (draftWatchdog !== null &&
      JSON.stringify(draftWatchdog) !== JSON.stringify(telemetry.stallWatchdog || null));

  const isScheduleDirty =
    draftSchedule !== null &&
    JSON.stringify(draftSchedule) !== JSON.stringify(telemetry.schedule || null);

  // Sync drafts when remote telemetry updates (unless modified locally by user)
  useEffect(() => {
    if (isHarvestDirty || isSyncDirty || isClusterDirty || isScheduleDirty) {
      return; // Guard: protect unsaved user edits from background polling overwrites
    }
    setDraftHarvestSchedule(telemetry.harvestSchedule || null);
    setDraftSyncRules(telemetry.syncRules);
    setDraftPeer(telemetry.peerCooperation || null);
    setDraftWatchdog(telemetry.stallWatchdog || null);
    setDraftSchedule(telemetry.schedule || null);
  }, [telemetry.lastHeartbeat, isHarvestDirty, isSyncDirty, isClusterDirty, isScheduleDirty]);

  // When switching between different clinic nodes, unconditionally reset drafts
  useEffect(() => {
    setDraftHarvestSchedule(telemetry.harvestSchedule || null);
    setDraftSyncRules(telemetry.syncRules);
    setDraftPeer(telemetry.peerCooperation || null);
    setDraftWatchdog(telemetry.stallWatchdog || null);
    setDraftSchedule(telemetry.schedule || null);
  }, [telemetry.nodeId]);

  const dirtySections: string[] = [];
  if (isClusterDirty) dirtySections.push('Cluster & Auto-Reboot');
  if (isHarvestDirty) dirtySections.push('PACS Harvester');
  if (isSyncDirty) dirtySections.push('S3 Cloud Sync');
  if (isScheduleDirty) dirtySections.push('Hours & Pause');

  const hasChanges = dirtySections.length > 0;

  const handleDiscard = () => {
    setDraftHarvestSchedule(telemetry.harvestSchedule || null);
    setDraftSyncRules(telemetry.syncRules);
    setDraftPeer(telemetry.peerCooperation || null);
    setDraftWatchdog(telemetry.stallWatchdog || null);
    setDraftSchedule(telemetry.schedule || null);
  };

  const handleSaveAll = async () => {
    setSavingAll(true);
    try {
      await onAction('save-all-settings', {
        harvestSchedule: draftHarvestSchedule,
        syncRules: draftSyncRules,
        peerCooperation: draftPeer,
        stallWatchdog: draftWatchdog,
        schedule: draftSchedule,
      });
    } finally {
      setSavingAll(false);
    }
  };

  return (
    <div className="space-y-4 text-xs font-sans pb-12">
      {/* 4-Tier DICOM Pipeline Architecture Milestone Tracker */}
      <ClinicPipelineHeader telemetry={telemetry} />

      {/* Sub-Section Filter Bar */}
      <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/40 border border-border/60 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubSection('all')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
            subSection === 'all'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>All Policies</span>
        </button>

        <button
          type="button"
          onClick={() => setSubSection('cluster')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
            subSection === 'cluster'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Network className="w-3.5 h-3.5 text-primary" />
          <span>Cluster &amp; Auto-Reboot</span>
        </button>

        <button
          type="button"
          onClick={() => setSubSection('pacs')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
            subSection === 'pacs'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Database className="w-3.5 h-3.5 text-primary" />
          <span>PACS Harvester</span>
        </button>

        <button
          type="button"
          onClick={() => setSubSection('s3')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
            subSection === 's3'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Cloud className="w-3.5 h-3.5 text-primary" />
          <span>S3 Cloud Sync</span>
        </button>

        <button
          type="button"
          onClick={() => setSubSection('schedule')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
            subSection === 'schedule'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-primary" />
          <span>Hours &amp; Pause</span>
        </button>
      </div>

      {/* Cluster & Watchdog Self-Healing Policies */}
      {(subSection === 'all' || subSection === 'cluster') && (
        <ClinicClusterWatchdogCard
          initialPeerCooperation={draftPeer}
          initialStallWatchdog={draftWatchdog}
          hideSaveButton={true}
          onChange={(peer, watchdog) => {
            setDraftPeer(peer);
            setDraftWatchdog(watchdog);
          }}
          loading={loading || savingAll}
        />
      )}

      {/* PACS Harvester Rules */}
      {(subSection === 'all' || subSection === 'pacs') && (
        <ClinicPacsHarvestCard
          initialSchedule={draftHarvestSchedule}
          hideSaveButton={true}
          onChange={(sched) => setDraftHarvestSchedule(sched)}
          onHarvestNow={(modalities, scope) => onAction('harvest-pacs', { modalities, scope })}
          loading={loading || savingAll}
        />
      )}

      {/* S3 Selective Sync & Filtering Rules */}
      {(subSection === 'all' || subSection === 's3') && (
        <ClinicS3SyncCard
          s3Status={telemetry.s3Status}
          initialRules={draftSyncRules}
          hideSaveButton={true}
          onChange={(rules) => setDraftSyncRules(rules)}
          onTestS3={() => onAction('test-s3')}
          loading={loading || savingAll}
        />
      )}

      {/* Operational Hours & Pause Control */}
      {(subSection === 'all' || subSection === 'schedule') && (
        <ClinicScheduleCard
          telemetry={telemetry}
          hideSaveButton={true}
          onChange={(sched) => setDraftSchedule(sched)}
          onPauseResume={(pause) => onAction(pause ? 'pause-sync' : 'resume-sync')}
          onRunDiagnostics={() => onAction('run-diagnostics')}
          loading={loading || savingAll}
        />
      )}

      {/* Single Master Save Bar (Sticky Footer) */}
      <ClinicSaveBar
        hasChanges={hasChanges}
        saving={savingAll}
        dirtySections={dirtySections}
        onSave={handleSaveAll}
        onDiscard={handleDiscard}
      />
    </div>
  );
}
