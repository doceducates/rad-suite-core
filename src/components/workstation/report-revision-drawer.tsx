'use client';

import React, { useState, useEffect } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { notify } from '@/services/notification.service';
import { History, RotateCcw, Clock, User, CheckCircle2, AlertTriangle, ChevronRight, FileText } from 'lucide-react';

export interface ReportRevisionItem {
  id: string;
  reportId: string;
  version: number;
  authorId?: string;
  authorName?: string;
  authorRole?: string;
  status: string;
  findings?: string;
  impression?: string;
  technique?: string;
  recommendation?: string;
  notes?: string;
  createdAt: string;
}

interface ReportRevisionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  reportId?: string;
  currentVersion?: number;
  onRestoreRevision: (restoredReport: any) => void;
}

export function ReportRevisionDrawer({
  isOpen,
  onClose,
  reportId,
  currentVersion = 1,
  onRestoreRevision,
}: ReportRevisionDrawerProps) {
  const [revisions, setRevisions] = useState<ReportRevisionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  useEffect(() => {
    if (!isOpen || !reportId) return;

    let mounted = true;
    setLoading(true);
    setConfirmRestore(false);

    fetch(`/api/reports/${reportId}/revisions`)
      .then((res) => res.json())
      .then((data) => {
        if (!mounted) return;
        if (data.success && data.revisions) {
          setRevisions(data.revisions);
          if (data.revisions.length > 0) {
            setSelectedVersion(data.revisions[0].version);
          }
        }
      })
      .catch((err) => {
        if (mounted) notify.error('Failed loading revisions', err.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, reportId]);

  const activeSelected = revisions.find((r) => r.version === selectedVersion) || revisions[0];

  const handleRestore = async () => {
    if (!reportId || !selectedVersion) return;
    setRestoring(true);
    try {
      const res = await fetch(`/api/reports/${reportId}/revisions/${selectedVersion}/restore`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success && data.report) {
        notify.success(`Restored to Version ${selectedVersion}`, {
          description: `Active editor updated. Preserved as new version ${data.version}.`,
        });
        onRestoreRevision({ ...data.report, version: data.version });
        onClose();
      } else {
        notify.error('Restore Failed', data.error || 'Could not restore revision');
      }
    } catch (err: any) {
      notify.error('Restore Exception', err.message);
    } finally {
      setRestoring(false);
      setConfirmRestore(false);
    }
  };

  const cleanPreview = (html?: string) => {
    if (!html) return '—';
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl">
      <div className="flex flex-col h-[70vh] min-h-[480px] -m-6">
        {/* Header telemetry banner */}
        <div className="px-6 py-3 border-b border-outline-variant/40 bg-surface-container-low flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-primary" />
            <span className="font-semibold text-on-surface">Audit Trail & Multi-Version Snapshots</span>
            <Badge variant="outline" className="font-mono text-[10px]">
              {revisions.length} {revisions.length === 1 ? 'Snapshot' : 'Snapshots'} Saved
            </Badge>
          </div>
          <span className="text-[11px] text-secondary font-mono">
            Rolling Cap: 10 drafts • Final versions pinned
          </span>
        </div>

        {/* Dual pane content */}
        <div className="flex-1 flex min-h-0 divide-x divide-outline-variant/40">
          {/* Left: Revisions timeline */}
          <div className="w-72 overflow-y-auto p-3 space-y-2 bg-surface-container-lowest">
            {loading ? (
              <div className="p-8 text-center text-xs text-secondary animate-pulse">
                Loading revision timeline...
              </div>
            ) : revisions.length === 0 ? (
              <div className="p-8 text-center text-xs text-secondary">
                No previous snapshots recorded yet. Snapshots are created on draft saves.
              </div>
            ) : (
              revisions.map((rev) => {
                const isSelected = rev.version === selectedVersion;
                const isLatest = rev.version === revisions[0]?.version;
                const isCurrent = rev.version === currentVersion;
                const dateStr = new Date(rev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => {
                      setSelectedVersion(rev.version);
                      setConfirmRestore(false);
                    }}
                    className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-primary/50 bg-primary/10 shadow-xs'
                        : 'border-outline-variant/40 bg-surface-container hover:bg-surface-container-high'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-mono font-bold text-xs text-primary flex items-center gap-1">
                        v{rev.version}
                        {isCurrent && (
                          <span className="text-[9px] px-1 rounded bg-primary/20 text-primary font-semibold">
                            Active
                          </span>
                        )}
                        {isLatest && !isCurrent && (
                          <span className="text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-600 font-semibold">
                            Latest
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[10px] text-secondary flex items-center gap-1">
                        <Clock className="w-3 h-3 text-secondary" />
                        {dateStr}
                      </span>
                    </div>

                    <div className="text-[11px] font-medium text-on-surface truncate">
                      {rev.notes || rev.status}
                    </div>

                    <div className="text-[10px] text-secondary truncate flex items-center gap-1 mt-0.5">
                      <User className="w-2.5 h-2.5" />
                      <span>{rev.authorName || 'Radiologist'}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right: Selected Version Inspection */}
          <div className="flex-1 flex flex-col min-w-0 bg-surface p-4 overflow-y-auto">
            {activeSelected ? (
              <div className="space-y-4 flex-1 flex flex-col">
                <div className="flex items-center justify-between pb-3 border-b border-outline-variant/40">
                  <div>
                    <h4 className="font-bold text-sm text-on-surface flex items-center gap-2">
                      <span>Snapshot Version {activeSelected.version}</span>
                      {activeSelected.version === currentVersion && (
                        <Badge variant="outline" className="text-[10px] uppercase font-mono text-primary border-primary/40 bg-primary/10">
                          Active Editor
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-[10px] uppercase font-mono">
                        {activeSelected.status}
                      </Badge>
                    </h4>
                    <span className="text-[11px] text-secondary font-mono">
                      Recorded on {new Date(activeSelected.createdAt).toLocaleString()} by {activeSelected.authorName}
                    </span>
                  </div>

                  {activeSelected.version !== currentVersion && (
                    <div>
                      {!confirmRestore ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmRestore(true)}
                          className="gap-1.5 text-xs text-amber-600 dark:text-amber-400 border-amber-500/40 hover:bg-amber-500/10"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Revert to v{activeSelected.version}</span>
                        </Button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={restoring}
                            onClick={handleRestore}
                            className="text-xs gap-1"
                          >
                            <span>Confirm Restore</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmRestore(false)}
                            className="text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Findings Preview */}
                <div className="space-y-1.5 flex-1">
                  <span className="font-semibold text-xs text-on-surface block">Findings Snapshot</span>
                  <div
                    className="p-3 rounded-xl border border-outline-variant/50 bg-surface-container-low text-xs text-on-surface font-sans max-h-48 overflow-y-auto leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: activeSelected.findings || '<p class="text-secondary italic">Empty findings</p>' }}
                  />
                </div>

                {/* Impression Preview */}
                <div className="space-y-1.5 flex-1">
                  <span className="font-semibold text-xs text-on-surface block">Impression Snapshot</span>
                  <div
                    className="p-3 rounded-xl border border-outline-variant/50 bg-surface-container-low text-xs text-on-surface font-sans max-h-48 overflow-y-auto leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: activeSelected.impression || '<p class="text-secondary italic">Empty impression</p>' }}
                  />
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-secondary my-auto">
                Select a version from the left timeline to inspect contents.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
