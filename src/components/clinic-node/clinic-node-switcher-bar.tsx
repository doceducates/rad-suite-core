'use client';

import React, { useState } from 'react';
import { HardDrive, Plus, Download, RefreshCw, Trash2, Radio, Pencil, Check, X, Copy, Cloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { ClinicAddNodeModal } from '@/components/clinic-node/clinic-add-node-modal';
import { DecommissionNodeModal } from '@/components/clinic-node/decommission-node-modal';
import { ClinicRelayConnectModal } from '@/components/clinic-node/clinic-relay-connect-modal';
import { notify } from '@/services/notification.service';
import type { ClinicNodeTelemetry } from '@/services/clinic-node.service';

interface ClinicNodeSwitcherBarProps {
  nodes: ClinicNodeTelemetry[];
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  onRefresh: () => void;
  onDeleteNode?: (nodeId: string, options?: { uninstallAgent: boolean }) => void | Promise<void>;
  loading?: boolean;
}

export function ClinicNodeSwitcherBar({
  nodes,
  selectedNodeId,
  onSelectNode,
  onRefresh,
  onDeleteNode,
  loading = false,
}: ClinicNodeSwitcherBarProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [decommissionTarget, setDecommissionTarget] = useState<ClinicNodeTelemetry | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editNameVal, setEditNameVal] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const allNodes = nodes.length > 0 ? nodes : [{ nodeId: selectedNodeId, name: selectedNodeId, online: false } as ClinicNodeTelemetry];
  const activeNode = allNodes.find((n) => n.nodeId === selectedNodeId) || allNodes[0];
  const onlineCount = allNodes.filter((n) => n.online).length;

  const handleStartRename = (e: React.MouseEvent, node: ClinicNodeTelemetry) => {
    e.stopPropagation();
    setEditingNodeId(node.nodeId);
    setEditNameVal(node.name || node.nodeId);
  };

  const handleSaveRename = async (nodeId: string) => {
    const trimmed = editNameVal.trim();
    if (!trimmed) {
      notify.error('Node name cannot be empty');
      return;
    }
    setSavingRename(true);
    try {
      const res = await fetch('/api/clinic-node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rename-node', nodeId, payload: { name: trimmed } }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Node renamed to '${trimmed}'`);
        setEditingNodeId(null);
        onRefresh();
      } else {
        throw new Error(data.error || 'Failed to rename node');
      }
    } catch (err: any) {
      notify.error(err.message || 'Could not rename node');
    } finally {
      setSavingRename(false);
    }
  };

  const handleCopyId = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(id);
    notify.info(`Copied unique Node ID: ${id}`);
  };

  const handleRemove = (e: React.MouseEvent, node: ClinicNodeTelemetry) => {
    e.stopPropagation();
    setDecommissionTarget(node);
  };

  return (
    <div className="space-y-3">
      {/* Top Header Card */}
      <Card className="border-outline-variant/60 bg-surface-container/50 shadow-xs">
        <CardContent className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 border border-primary/20">
              <Radio className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-on-surface">Clinic Edge Nodes Manager</span>
                <Badge variant="outline" className="font-mono text-[10px] text-primary border-primary/30">
                  {allNodes.length} {allNodes.length === 1 ? 'Node' : 'Nodes'} Configured
                </Badge>
                <Badge
                  variant="outline"
                  className={`font-mono text-[10px] ${
                    onlineCount > 0
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                  }`}
                >
                  {onlineCount} Online
                </Badge>
              </div>
              <p className="text-[11px] text-secondary mt-0.5">
                Switch active controller between hospital PCs, deploy new edge units, and manage PACS sync rules.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRelayModalOpen(true)}
              className="gap-1.5 text-xs h-8 cursor-pointer"
              title="Configure Remote Cloud Relay bridge for desktop / localhost clients"
            >
              <Cloud className="w-3.5 h-3.5 text-primary" />
              <span>Cloud Relay</span>
            </Button>

            <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading} className="gap-1.5 text-xs h-8">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            <a
              href="/api/clinic-node/bundle"
              download="clinic-node-package.zip"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline-variant/60 bg-surface-container text-xs font-medium hover:bg-surface-container-high transition-colors h-8"
              title="Download standard universal offline installer package (.ZIP) for any clinic PC"
            >
              <Download className="w-3.5 h-3.5 text-primary" />
              Download Installer (.ZIP)
            </a>

            <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)} className="gap-1.5 text-xs h-8">
              <Plus className="w-3.5 h-3.5" />
              Add Clinic Node
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Node Selector Cards Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {allNodes.map((node) => {
          const isSelected = node.nodeId === selectedNodeId;
          const isOnline = Boolean(node.online);
          const isEditing = editingNodeId === node.nodeId;

          return (
            <div
              key={node.nodeId}
              onClick={() => onSelectNode(node.nodeId)}
              className={`p-3 rounded-xl border transition-all cursor-pointer select-none text-left relative ${
                isSelected
                  ? 'bg-primary/10 border-primary ring-2 ring-primary/20 shadow-xs'
                  : 'bg-card border-outline-variant/50 hover:bg-surface-container/60 hover:border-outline-variant'
              }`}
            >
              {/* Header: Friendly Name or Inline Edit */}
              <div className="flex items-start justify-between gap-1.5">
                {isEditing ? (
                  <div className="flex items-center gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      value={editNameVal}
                      onChange={(e) => setEditNameVal(e.target.value)}
                      className="h-6 px-1.5 text-xs font-bold rounded border border-primary bg-background text-on-surface w-full"
                      autoFocus
                      disabled={savingRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRename(node.nodeId);
                        if (e.key === 'Escape') setEditingNodeId(null);
                      }}
                    />
                    <button type="button" onClick={() => handleSaveRename(node.nodeId)} disabled={savingRename} className="p-1 text-emerald-500 hover:bg-emerald-500/10 rounded">
                      <Check className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => setEditingNodeId(null)} className="p-1 text-secondary hover:bg-surface-container rounded">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <div className="min-w-0 flex items-center gap-1.5 flex-1">
                    <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${isOnline ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50 animate-pulse' : 'bg-zinc-400'}`} />
                    <span className="font-bold text-xs text-on-surface truncate" title={node.name || node.nodeId}>
                      {node.name || node.nodeId}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleStartRename(e, node)}
                      className="p-0.5 rounded text-secondary/50 hover:text-primary hover:bg-primary/10 transition-colors"
                      title="Rename node"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 shrink-0">
                  {isSelected && (
                    <Badge variant="outline" className="text-[9px] bg-primary/20 text-primary border-primary/40 px-1.5 py-0">
                      ACTIVE
                    </Badge>
                  )}
                  {onDeleteNode && !isEditing && (
                    <button
                      type="button"
                      onClick={(e) => handleRemove(e, node)}
                      className="p-1 rounded text-secondary hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Decommission node"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Subtitle: Database ID + Original Hostname */}
              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-mono text-secondary">
                <div className="flex items-center gap-1 truncate" title={`Target Node ID: ${node.nodeId}`}>
                  <span className="text-[9px] text-secondary/60">ID:</span>
                  <span className="truncate max-w-[105px] text-on-surface/90 font-semibold">{node.nodeId}</span>
                  <button type="button" onClick={(e) => handleCopyId(e, node.nodeId)} className="p-0.5 text-secondary/50 hover:text-primary" title="Copy Node ID">
                    <Copy className="w-2.5 h-2.5" />
                  </button>
                </div>
                {node.hostname && (
                  <span className="text-[9px] px-1 py-0.2 rounded bg-surface-container-high text-secondary/90 shrink-0 border border-outline-variant/30" title={`OS Hostname: ${node.hostname}`}>
                    🖥️ {node.hostname}
                  </span>
                )}
              </div>

              {/* Metrics line */}
              <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-secondary border-t border-outline-variant/30 pt-1.5">
                <div>
                  <span className="block text-[8px] uppercase tracking-wider text-secondary/70">Status</span>
                  <span className={`font-semibold ${isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500'}`}>
                    {isOnline ? '🟢 Online' : '🔴 Offline'}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] uppercase tracking-wider text-secondary/70">Cases Today</span>
                  <span className="font-mono font-semibold text-on-surface">{node.casesToday ?? 0}</span>
                </div>
              </div>

              {node.disk && (
                <div className="mt-1 text-[10px] text-secondary flex items-center justify-between">
                  <span>Disk Free: {node.disk.freeGb ?? '--'} GB</span>
                  <span className="font-mono text-[9px]">{node.disk.usedPercent ?? 0}%</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Active Node Confirmation Pill */}
      <div className="px-3.5 py-2 rounded-xl bg-surface-container border border-outline-variant/40 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <HardDrive className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-secondary text-[11px]">Controlling:</span>
          <span className="font-bold text-on-surface">{activeNode.name || activeNode.nodeId}</span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high text-secondary border border-outline-variant/30">
            ID: {activeNode.nodeId}
          </span>
          {activeNode.hostname && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high text-secondary border border-outline-variant/30">
              🖥️ {activeNode.hostname}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
              activeNode.online
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
            }`}
          >
            {activeNode.online ? '🟢 Connected (Session 0)' : '🔴 Offline (Standby)'}
          </span>
          {activeNode.relayedFrom && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-primary/10 text-primary border border-primary/25">
              ☁️ Relayed via {activeNode.relayedFrom.replace(/^https?:\/\//, '')}
            </span>
          )}
        </div>
        <span className="text-[10px] text-secondary hidden sm:inline">
          All actions below execute strictly on this node
        </span>
      </div>

      <ClinicAddNodeModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onNodeRegistered={(newNodeId) => {
          onSelectNode(newNodeId);
          onRefresh();
        }}
      />

      <DecommissionNodeModal
        isOpen={decommissionTarget !== null}
        onClose={() => setDecommissionTarget(null)}
        node={decommissionTarget}
        onConfirm={async (nodeId, options) => {
          await onDeleteNode?.(nodeId, options);
        }}
        loading={loading}
      />

      <ClinicRelayConnectModal
        isOpen={relayModalOpen}
        onClose={() => setRelayModalOpen(false)}
        onConfigChanged={onRefresh}
      />
    </div>
  );
}
