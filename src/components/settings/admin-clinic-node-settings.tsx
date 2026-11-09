'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Activity, Sliders, HardDrive, Wrench } from 'lucide-react';
import { ClinicNodeSwitcherBar } from '@/components/clinic-node/clinic-node-switcher-bar';
import { ClinicNodeOverviewTab } from '@/components/clinic-node/clinic-node-overview-tab';
import { ClinicNodeConfigTab } from '@/components/clinic-node/clinic-node-config-tab';
import { ClinicNodeToolsTab } from '@/components/clinic-node/clinic-node-tools-tab';
import { ClinicResidentStudiesCard } from '@/components/clinic-node/clinic-resident-studies-card';
import { ClinicLivePatientQueryCard } from '@/components/clinic-node/clinic-live-patient-query-card';
import { Badge } from '@/components/ui/badge';
import { notify } from '@/services/notification.service';
import type { ClinicNodeTelemetry, ClinicActionType } from '@/services/clinic-node.service';

type ClinicNodeTab = 'overview' | 'config' | 'studies' | 'tools';

const INITIAL_TELEMETRY: ClinicNodeTelemetry = {
  nodeId: 'clinic-pc-primary',
  online: false,
  orthancStatus: 'stopped',
  disk: { totalGb: 512, usedGb: 142, freeGb: 370, usedPercent: 28, maxStorageSizeGb: 100 },
  casesToday: 0,
  targetCases: 50,
  instancesToday: 0,
  syncedStudies: [],
  lastHeartbeat: null,
  pendingAction: null,
  autoRetention: { enabled: false, ageDays: 3 },
  localStudies: [],
};

export function AdminClinicNodeSettings() {
  const [telemetry, setTelemetry] = useState<ClinicNodeTelemetry>(INITIAL_TELEMETRY);
  const [nodes, setNodes] = useState<ClinicNodeTelemetry[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('clinic-pc-primary');
  const [activeTab, setActiveTab] = useState<ClinicNodeTab>('overview');
  const [loading, setLoading] = useState(false);

  const fetchTelemetry = useCallback(async (nodeId?: string) => {
    setLoading(true);
    try {
      const activeId = nodeId || selectedNodeId;
      const res = await fetch(`/api/clinic-node?nodeId=${encodeURIComponent(activeId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.telemetry) setTelemetry(data.telemetry);
        if (Array.isArray(data.nodes) && data.nodes.length > 0) {
          setNodes(data.nodes);
          if (!data.nodes.some((n: any) => n.nodeId === activeId)) {
            const fallback = data.nodes.find((n: any) => n.online)?.nodeId || data.nodes[0]?.nodeId;
            if (fallback && fallback !== activeId) {
              setSelectedNodeId(fallback);
              fetchTelemetry(fallback);
            }
          }
        }
      }
    } catch {
      // Automatic recovery on next poll
    } finally {
      setLoading(false);
    }
  }, [selectedNodeId]);

  useEffect(() => {
    fetchTelemetry();
    const interval = setInterval(() => fetchTelemetry(), 6000);
    return () => clearInterval(interval);
  }, [fetchTelemetry]);

  const handleAction = async (action: ClinicActionType, payload?: any) => {
    try {
      const res = await fetch('/api/clinic-node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId: selectedNodeId, action, payload }),
      });
      const data = await res.json();
      if (data.success) {
        const msg = data.message || `Action '${action}' submitted.`;
        notify.success(msg);
        await fetchTelemetry();
      } else {
        throw new Error(data.error || 'Failed executing action');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error communicating with clinic node');
    }
  };

  const handleDeleteNode = async (nodeId: string, options?: { uninstallAgent?: boolean }) => {
    try {
      const res = await fetch('/api/clinic-node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId, action: 'remove-node', payload: options }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(data.message || `Node '${nodeId}' decommissioned.`);
        const remaining = nodes.filter((n) => n.nodeId !== nodeId);
        setNodes(remaining);
        const nextId = remaining[0]?.nodeId || '';
        if (selectedNodeId === nodeId) {
          setSelectedNodeId(nextId);
          fetchTelemetry(nextId);
        } else {
          fetchTelemetry();
        }
      } else {
        throw new Error(data.error || 'Failed to remove node');
      }
    } catch (e: any) {
      notify.error(e.message || `Failed to remove node '${nodeId}'`);
      throw e;
    }
  };

  const handleUploadStudy = async (accession: string) => {
    try {
      const res = await fetch('/api/pacs/bulk-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessions: [accession] }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Study ${accession} queued for S3 upload.`);
        await fetchTelemetry(selectedNodeId);
      } else {
        throw new Error(data.error || 'Failed queueing S3 upload');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error queueing S3 upload');
    }
  };

  const handlePullStudy = async (accession: string) => {
    try {
      const res = await fetch('/api/pacs/hospital-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accession, modality: 'MR' }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`C-GET pull triggered on Clinic PC for ${accession}.`);
        await fetchTelemetry(selectedNodeId);
      } else {
        throw new Error(data.error || 'Failed pulling study from PACS');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error pulling study from PACS');
    }
  };

  const handleSyncAll = async () => {
    const unsynced = (telemetry.localStudies || [])
      .filter((s) => !s.isSyncedToS3 && s.state !== 'synced')
      .map((s) => s.accession);
    if (unsynced.length === 0) {
      notify.info('All resident studies are already synced to S3.');
      return;
    }
    try {
      const res = await fetch('/api/pacs/bulk-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessions: unsynced }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Queued ${unsynced.length} studies for S3 cloud sync.`);
        await fetchTelemetry(selectedNodeId);
      } else {
        throw new Error(data.error || 'Failed queueing batch sync');
      }
    } catch (err: any) {
      notify.error(err.message || 'Error queueing S3 upload');
    }
  };

  const localCount = (telemetry.localStudies || []).length;

  return (
    <div className="space-y-5 text-xs font-sans">
      {/* Node Switcher & Provisioning Bar */}
      <ClinicNodeSwitcherBar
        nodes={nodes}
        selectedNodeId={selectedNodeId}
        onSelectNode={(nodeId) => {
          setSelectedNodeId(nodeId);
          fetchTelemetry(nodeId);
        }}
        onRefresh={() => fetchTelemetry(selectedNodeId)}
        onDeleteNode={handleDeleteNode}
        loading={loading}
      />

      {/* 4-Tab Decluttered Navigation Bar */}
      <div className="flex items-center gap-2 border-b border-border/80 pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
            activeTab === 'overview'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Live Monitor</span>
          <span
            className={`w-2 h-2 rounded-full ${
              telemetry.online ? 'bg-emerald-400' : 'bg-rose-400'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('config')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
            activeTab === 'config'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Node Settings</span>
          <Badge
            variant="outline"
            className={`text-[9px] px-1.5 py-0 font-mono ${
              activeTab === 'config'
                ? 'border-primary-foreground/40 text-primary-foreground'
                : 'border-border text-muted-foreground'
            }`}
          >
            Policies
          </Badge>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('studies')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
            activeTab === 'studies'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          <span>Patients &amp; Diagnostics</span>
          {localCount > 0 && (
            <Badge
              variant="outline"
              className={`text-[9px] px-1.5 py-0 font-mono ${
                activeTab === 'studies'
                  ? 'border-primary-foreground/40 text-primary-foreground'
                  : 'bg-primary/10 text-primary border-primary/20'
              }`}
            >
              {localCount}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tools')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
            activeTab === 'tools'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Diagnostic Tools</span>
        </button>
      </div>

      {/* Tab Panels */}
      {activeTab === 'overview' && (
        <ClinicNodeOverviewTab
          telemetry={telemetry}
          nodes={nodes}
          selectedNodeId={selectedNodeId}
          loading={loading}
          onRefresh={() => fetchTelemetry(selectedNodeId)}
          onAction={handleAction}
        />
      )}

      {activeTab === 'config' && (
        <ClinicNodeConfigTab
          telemetry={telemetry}
          selectedNodeId={selectedNodeId}
          loading={loading}
          onAction={handleAction}
        />
      )}

      {activeTab === 'studies' && (
        <div className="space-y-5">
          <ClinicLivePatientQueryCard
            localStudies={telemetry.localStudies || []}
            onAction={handleAction}
            onRefreshNode={() => fetchTelemetry(selectedNodeId)}
            loadingNode={loading}
          />
          <ClinicResidentStudiesCard
            studies={telemetry.localStudies || []}
            onPurgeStudy={(accession) => handleAction('purge-local-study', { accession })}
            onUploadStudy={handleUploadStudy}
            onPullStudy={handlePullStudy}
            onSyncAll={handleSyncAll}
            onRefresh={() => fetchTelemetry(selectedNodeId)}
            loading={loading}
          />
        </div>
      )}

      {activeTab === 'tools' && (
        <ClinicNodeToolsTab
          telemetry={telemetry}
          selectedNodeId={selectedNodeId}
          loading={loading}
          onAction={handleAction}
        />
      )}
    </div>
  );
}
