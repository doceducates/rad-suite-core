'use client';

// Layer 4 (Presentation): Uncluttered Directly-Editable Positive Findings List
// Strict File Size Invariant: Target < 250 lines, max 350 lines

import React from 'react';
import { Plus, Trash2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DiscussionFinding } from '@/services/discussion.service';

interface DiscussionPositiveFindingsListProps {
  findings: DiscussionFinding[];
  onUpdateFinding: (id: string, updated: Partial<DiscussionFinding>) => void;
  onAddFinding: () => void;
  onDeleteFinding: (id: string) => void;
}

export function DiscussionPositiveFindingsList({
  findings,
  onUpdateFinding,
  onAddFinding,
  onDeleteFinding,
}: DiscussionPositiveFindingsListProps) {
  return (
    <div className="flex flex-col h-full space-y-3 font-body">
      {/* 1. Header Bar: Title, Count Badge, and Add Finding Action */}
      <div className="flex items-center justify-between shrink-0 pb-1 border-b border-outline-variant/20">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-on-surface uppercase tracking-wider">
            Positive Findings
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
            {findings.length} {findings.length === 1 ? 'Finding' : 'Findings'}
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={onAddFinding}
          className="gap-1.5 text-xs py-1 px-2.5 font-medium border border-outline-variant/40 hover:border-primary/60 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-primary" />
          <span>Add Finding</span>
        </Button>
      </div>

      {/* 2. Scrollable Findings Cards List */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 select-text">
        {findings.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center p-6 text-center rounded-xl border border-dashed border-outline-variant/30 bg-surface-container-lowest/40 text-secondary">
            <AlertCircle className="w-6 h-6 text-secondary/60 mb-2" />
            <p className="text-xs font-semibold text-on-surface">No Positive Findings Added</p>
            <p className="text-[11px] text-secondary mt-1 max-w-xs">
              Baseline unremarkable. Click &quot;Add Finding&quot; above to log an abnormality, or dictate notes on the right.
            </p>
          </div>
        ) : (
          findings.map((item, index) => (
            <div
              key={item.id || `finding-${index}`}
              className="p-3 rounded-xl border border-outline-variant/30 bg-surface-container-low/70 hover:border-amber-500/40 transition-colors space-y-2 shadow-2xs group"
            >
              {/* Finding Card Top Bar: Editable Label & Delete Action */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) => onUpdateFinding(item.id, { label: e.target.value })}
                    placeholder="e.g. L4–L5 or Alignment"
                    className="font-semibold text-xs text-on-surface bg-transparent border-b border-transparent hover:border-outline-variant/60 focus:border-amber-400 focus:outline-none px-1 py-0.5 w-full max-w-[240px] truncate"
                    title="Click to edit finding label/level"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteFinding(item.id)}
                  className="opacity-70 hover:opacity-100 p-1 rounded text-secondary hover:text-rose-400 hover:bg-rose-950/20 transition-all cursor-pointer shrink-0"
                  title="Remove this finding"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Editable Finding Description Textarea */}
              <textarea
                rows={2}
                value={item.text}
                onChange={(e) => onUpdateFinding(item.id, { text: e.target.value })}
                placeholder="Enter positive finding description (e.g. Diffuse disc bulge compressing traversing root)..."
                className="w-full rounded-lg p-2.5 text-xs leading-relaxed border border-outline-variant/40 bg-surface text-on-surface placeholder:text-secondary/40 focus:outline-none focus:border-amber-400/80 resize-y"
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
