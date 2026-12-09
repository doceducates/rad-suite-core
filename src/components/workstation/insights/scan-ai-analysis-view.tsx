'use client';

import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Modal, ModalHeader, ModalTitle, ModalBody } from '@/components/ui/modal';
import { notify } from '@/services/notification.service';
import { backgroundTasks } from '@/services/background-tasks.service';
import { Cpu, Play, Square, CheckCircle2, AlertTriangle, Sparkles, ArrowDownToLine, Image as ImageIcon } from 'lucide-react';

interface ScanAiAnalysisViewProps {
  accessionNumber?: string;
  localCaseId?: string;
  modality?: string;
  studyDescription?: string;
  patientAge?: string | number;
  clinicalHistory?: string;
  onApplyDraft?: (draft: { findings: string; impression: string }) => void;
}

function inferDefaultRegion(modality?: string, desc?: string): 'spine' | 'brain' | 'body_ct' {
  const txt = `${modality || ''} ${desc || ''}`.toLowerCase();
  if (/spine|lumbar|cervical|thoracic|ls|cs/.test(txt)) return 'spine';
  if (/brain|head|neuro/.test(txt)) return 'brain';
  return 'body_ct';
}

export function ScanAiAnalysisView({
  accessionNumber,
  localCaseId,
  modality,
  studyDescription,
  patientAge,
  clinicalHistory,
  onApplyDraft,
}: ScanAiAnalysisViewProps) {
  const [region, setRegion] = useState<'spine' | 'brain' | 'body_ct'>(() => inferDefaultRegion(modality, studyDescription));
  const [useQuantModel, setUseQuantModel] = useState(true);
  const [visualThink, setVisualThink] = useState(true);
  const [blindMode, setBlindMode] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [zoomImage, setZoomImage] = useState<{ label: string; url: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleStop = () => {
    abortRef.current?.abort();
    setRunning(false);
    notify.warning('Scan AI analysis stopped.');
  };

  const handleRun = async () => {
    if (running) return;
    const taskId = `scan_ai_${accessionNumber || localCaseId || Date.now()}`;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setResult(null);

    notify.progress({
      id: taskId,
      title: `MedGemma 2 Scan AI (${accessionNumber || localCaseId || 'Local'})`,
      current: 1,
      total: 3,
      unit: 'phases',
      statusText: 'Running DICOM tools & SpineNetV2/MONAI...',
    });
    backgroundTasks.registerCancelHandler(taskId, () => controller.abort());

    try {
      const res = await fetch('/api/ai/analyze-case', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessionNumber,
          localCaseId,
          modality,
          patientAge,
          clinicalHistory,
          region,
          useQuantModel,
          visualThink,
          blindMode,
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      setResult(data);

      if (data.ok) {
        notify.updateProgress(taskId, { current: 3, total: 3, completed: true, statusText: `Completed in ${(data.totalMs / 1000).toFixed(1)}s` });
        notify.success(`MedGemma 2 finished analysis in ${(data.totalMs / 1000).toFixed(1)}s.`);
      } else {
        notify.updateProgress(taskId, { current: 3, total: 3, completed: true, statusText: data.error || 'Failed' });
        notify.error(data.error || 'Scan AI analysis failed.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        notify.error(err?.message || 'Scan AI request failed.');
      }
      notify.updateProgress(taskId, { current: 3, total: 3, completed: true, statusText: 'Stopped' });
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleInsertDraft = () => {
    if (!result?.draft || !onApplyDraft) return;
    onApplyDraft({
      findings: result.draft.findingsHtml,
      impression: result.draft.impressionHtml,
    });
    notify.success('Inserted MedGemma 2 provisional draft into report editor.');
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      {/* Control Card */}
      <div className="p-3 rounded-xl border border-outline-variant/60 bg-surface-container space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary shrink-0" />
            <span className="font-bold text-on-surface">MedGemma 2 + SpineNet/MONAI</span>
          </div>
          <Badge variant="outline" className="text-[10px] font-mono">Local 6GB GPU</Badge>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {([
            { id: 'spine', label: 'Spine MRI' },
            { id: 'brain', label: 'Brain MRI' },
            { id: 'body_ct', label: 'Body CT' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRegion(opt.id)}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                region === opt.id ? 'bg-primary/15 border-primary text-primary' : 'border-outline-variant/50 text-secondary hover:text-on-surface'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-secondary">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={useQuantModel} onChange={(e) => setUseQuantModel(e.target.checked)} className="accent-primary" />
            <span>{region === 'spine' ? 'SpineNetV2' : 'MONAI 3D'}</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={visualThink} onChange={(e) => setVisualThink(e.target.checked)} className="accent-primary" />
            <span>Deep Visual Reasoning</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={blindMode} onChange={(e) => setBlindMode(e.target.checked)} className="accent-primary" />
            <span>Blind Draft</span>
          </label>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <Button size="sm" variant="primary" onClick={handleRun} isLoading={running} className="flex-1 gap-1.5 text-xs">
            <Play className="w-3.5 h-3.5 fill-current" />
            {running ? 'Analyzing DICOM & Running Tools...' : 'Run MedGemma 2 Scan Analysis'}
          </Button>
          {running && (
            <Button size="sm" variant="danger" onClick={handleStop} className="gap-1 text-xs">
              <Square className="w-3 h-3 fill-current" /> Stop
            </Button>
          )}
        </div>
      </div>

      {/* Error Box */}
      {result && !result.ok && result.error && (
        <div className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Analysis could not complete</p>
            <p className="text-[11px] opacity-90 mt-0.5">{result.error}</p>
          </div>
        </div>
      )}

      {/* Visual Results */}
      {result && (result.images?.length > 0 || result.draft) && (
        <div className="space-y-3">
          {/* Scout & Zoomed Crops Gallery */}
          {result.images?.length > 0 && (
            <div className="p-2.5 rounded-xl border border-outline-variant/50 bg-surface-container-low space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-on-surface">
                <span className="flex items-center gap-1.5"><ImageIcon className="w-3.5 h-3.5 text-primary" /> Scout & Key Slice Crops</span>
                <span className="text-[10px] font-mono text-secondary">{(result.totalMs / 1000).toFixed(1)}s · {result.model}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {result.images.map((img: any) => (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => setZoomImage(img)}
                    className="group rounded-lg overflow-hidden border border-outline-variant/40 bg-black text-left cursor-pointer hover:border-primary"
                  >
                    <img src={img.url} alt={img.label} className="w-full h-20 object-contain" />
                    <div className="px-1.5 py-0.5 text-[10px] truncate bg-surface-container text-secondary group-hover:text-primary">
                      {img.label}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quantitative Grades */}
          {result.quantRows?.length > 0 && (
            <div className="p-2.5 rounded-xl border border-outline-variant/50 bg-surface-container-low space-y-1.5">
              <div className="text-[11px] font-semibold text-on-surface">{result.quantEngine} Quantitative Output</div>
              <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[10px]">
                {result.quantRows.slice(0, 7).map((row: any, idx: number) => (
                  <div key={idx} className="flex items-center justify-between px-2 py-1 rounded bg-surface-container">
                    <span className="font-bold text-primary">{row.level || `Label ${row.labelId}`}</span>
                    <span className="text-secondary">
                      {row.Pfirrmann !== undefined
                        ? `Pfirrmann ${row.Pfirrmann} · Narrow ${row.Narrowing} · Marrow ${row.UpperMarrow}/${row.LowerMarrow}`
                        : `${row.volumeCm3} cm³`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tool Trace */}
          {result.toolTrace?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {result.toolTrace.map((t: any, i: number) => (
                <Badge key={i} variant={t.ok ? 'outline' : 'danger'} className="text-[10px] font-mono">
                  {t.toolName.replace('radsuite_dicom_', '').replace('radsuite_', '')} ({(t.durationMs / 1000).toFixed(1)}s)
                </Badge>
              ))}
            </div>
          )}

          {/* Draft Preview + Insert Button */}
          {result.draft && (
            <div className="p-3 rounded-xl border border-primary/40 bg-surface-container space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-on-surface flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" /> Provisional AI Draft
                </span>
                {result.guard?.passed && (
                  <Badge variant="success" className="text-[10px] gap-1">
                    <CheckCircle2 className="w-3 h-3" /> LGH Guard Passed
                  </Badge>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto p-2.5 rounded-lg bg-background border border-outline-variant/40 prose prose-xs dark:prose-invert max-w-none text-[11px]"
                   dangerouslySetInnerHTML={{ __html: result.draft.findingsHtml + '<h3>Impression</h3>' + result.draft.impressionHtml }} />

              {onApplyDraft && (
                <Button size="sm" variant="primary" onClick={handleInsertDraft} className="w-full gap-1.5 text-xs">
                  <ArrowDownToLine className="w-3.5 h-3.5" /> Insert Draft into Report Editor
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      <Modal isOpen={Boolean(zoomImage)} onClose={() => setZoomImage(null)} size="xl">
        <ModalHeader onClose={() => setZoomImage(null)}>
          <ModalTitle>{zoomImage?.label || 'Scout Image'}</ModalTitle>
        </ModalHeader>
        <ModalBody className="bg-black flex justify-center p-3">
          {zoomImage && (
            <img src={zoomImage.url} alt={zoomImage.label} className="max-h-[75vh] object-contain" />
          )}
        </ModalBody>
      </Modal>
    </div>
  );
}
