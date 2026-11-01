'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronDown, Check } from 'lucide-react';
import { Button } from './button';
import { CalendarPicker } from './calendar-picker';

export interface DateRangePreset {
  id: string;
  label: string;
  shortLabel: string;
}

export const DEFAULT_DATE_PRESETS: DateRangePreset[] = [
  { id: '48h', label: 'Today & Yesterday (Default)', shortLabel: 'Today & Yesterday' },
  { id: 'today', label: 'Today Only', shortLabel: 'Today' },
  { id: 'yesterday', label: 'Yesterday Only', shortLabel: 'Yesterday' },
  { id: '7d', label: 'Past 7 Days', shortLabel: '7d' },
  { id: '30d', label: 'Past 30 Days', shortLabel: '30d' },
  { id: 'all', label: 'All Historical Dates', shortLabel: 'All Time' },
];

export interface DateRangeDropdownProps {
  value: string;
  onChange: (preset: string, customFrom?: string, customTo?: string) => void;
  customFrom?: string;
  customTo?: string;
  className?: string;
  align?: 'left' | 'right';
  presets?: DateRangePreset[];
}

export function DateRangeDropdown({
  value,
  onChange,
  customFrom = '',
  customTo = '',
  className = '',
  align = 'left',
  presets = DEFAULT_DATE_PRESETS,
}: DateRangeDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [tempFrom, setTempFrom] = useState(customFrom);
  const [tempTo, setTempTo] = useState(customTo);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  const activePreset = presets.find((p) => p.id === value);
  const isCustom = value === 'custom' || (!activePreset && (customFrom || customTo));

  const triggerLabel = isCustom
    ? customFrom && customTo
      ? `${customFrom} → ${customTo}`
      : customFrom
      ? `From ${customFrom}`
      : customTo
      ? `Until ${customTo}`
      : 'Custom Range'
    : activePreset?.shortLabel || 'Select Date';

  const handleSelectPreset = (presetId: string) => {
    onChange(presetId);
    setIsOpen(false);
  };

  return (
    <div className={`relative inline-block text-xs font-sans ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-surface-container transition-colors shadow-2xs cursor-pointer select-none"
        title="Filter by acquisition or scheduled date"
      >
        <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="font-medium truncate max-w-[140px] sm:max-w-[180px]">{triggerLabel}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } mt-1.5 w-72 p-3 bg-card border border-border rounded-xl shadow-lg z-50 animate-in fade-in zoom-in-95 duration-150 text-foreground`}
        >
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 px-1">
            Date Presets
          </div>

          <div className="space-y-0.5">
            {presets.map((preset) => {
              const isSelected = value === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer text-left ${
                    isSelected
                      ? 'bg-primary/15 text-primary font-semibold'
                      : 'text-foreground hover:bg-surface-container'
                  }`}
                >
                  <span>{preset.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                </button>
              );
            })}
          </div>

          <div className="border-t border-border my-2.5" />

          {/* Custom Date Range Smart Calendar Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Custom Calendar
              </span>
              {(tempFrom || tempTo) && (
                <span className="text-[10px] font-mono text-primary font-bold">
                  {tempFrom || '...'} → {tempTo || '...'}
                </span>
              )}
            </div>

            <CalendarPicker
              mode="range"
              fromDate={tempFrom}
              toDate={tempTo}
              onSelectRange={(from, to) => {
                setTempFrom(from || '');
                setTempTo(to || '');
              }}
              showPresets={false}
              className="p-1 border-0 shadow-none bg-transparent w-full"
            />

            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!tempFrom}
              onClick={() => {
                onChange('custom', tempFrom || undefined, tempTo || undefined);
                setIsOpen(false);
              }}
              className="w-full h-7 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Apply Custom Range
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
