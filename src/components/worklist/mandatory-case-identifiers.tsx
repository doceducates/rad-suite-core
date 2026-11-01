import React from 'react';

interface MandatoryCaseIdentifiersProps {
  mrn: string;
  accessionNumber: string;
  onMrnChange: (val: string) => void;
  onAccessionChange: (val: string) => void;
  onGenerateMrn?: () => void;
  onGenerateAccession?: () => void;
  readOnlyAccession?: boolean;
}

export function MandatoryCaseIdentifiers({
  mrn,
  accessionNumber,
  onMrnChange,
  onAccessionChange,
  onGenerateMrn,
  onGenerateAccession,
  readOnlyAccession = false,
}: MandatoryCaseIdentifiersProps) {
  const hasIdentifier = Boolean(mrn.trim() || accessionNumber.trim());

  return (
    <div className="p-3 rounded-xl border border-primary/20 bg-primary/5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-primary flex items-center gap-1.5">
          <span>Mandatory Case Identifiers</span>
          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
              hasIdentifier
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            }`}
          >
            {hasIdentifier ? '✓ Valid' : '⚠️ At least 1 required'}
          </span>
        </span>
        <span className="text-[10px] text-secondary">At least one of MRN or Accession is mandatory</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-semibold text-secondary">MR Number (MRN)</label>
            {onGenerateMrn && (
              <button
                type="button"
                onClick={onGenerateMrn}
                className="text-[10px] text-primary hover:underline font-mono cursor-pointer"
              >
                + Auto-Gen
              </button>
            )}
          </div>
          <input
            type="text"
            value={mrn}
            onChange={(e) => onMrnChange(e.target.value)}
            placeholder="e.g. MRN-261005-1049"
            className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs text-on-surface font-mono focus:ring-1 focus:ring-primary outline-none"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-semibold text-secondary">Accession Number</label>
            {onGenerateAccession && (
              <button
                type="button"
                onClick={onGenerateAccession}
                className="text-[10px] text-primary hover:underline font-mono cursor-pointer"
              >
                + Auto-Gen
              </button>
            )}
          </div>
          <input
            type="text"
            value={accessionNumber}
            readOnly={readOnlyAccession}
            onChange={(e) => onAccessionChange(e.target.value)}
            placeholder="e.g. MAN-261005-A1B2"
            className={`w-full px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs font-mono outline-none ${
              readOnlyAccession
                ? 'bg-surface-container-high text-secondary cursor-not-allowed'
                : 'bg-surface-container-lowest text-on-surface focus:ring-1 focus:ring-primary'
            }`}
          />
        </div>
      </div>
    </div>
  );
}
