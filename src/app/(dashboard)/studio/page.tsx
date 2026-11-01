'use client';

import { useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Copy, Sparkles, Volume2, Trash2 } from 'lucide-react';
import { CLINICAL_MACROS } from '@/components/editor/clinical-macros-bar';
import { SmartDictationMic } from '@/components/editor/smart-dictation-mic';
import { AudioAssessmentCard } from '@/components/editor/audio-assessment-card';
import { AudioAssessmentReport } from '@/types/dictation';

export default function StudioPage() {
  const [transcript, setTranscript] = useState('');
  const [copied, setCopied] = useState(false);
  const [assessing, setAssessing] = useState(false);
  const [structuring, setStructuring] = useState(false);
  const [prosodyReport, setProsodyReport] = useState<AudioAssessmentReport | null>(null);

  const handleDictatedText = (text: string, action?: string) => {
    if (action === 'CLEAR_ALL') {
      setTranscript('');
      return;
    }
    if (action === 'DELETE_LAST_FINDING') {
      setTranscript((prev) => prev.replace(/\n?[^\n]+$/, ''));
      return;
    }
    setTranscript((prev) => (prev ? prev + '\n' : '') + text);
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(transcript);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const runStructuringAI = async () => {
    if (!transcript) return;
    setStructuring(true);
    try {
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: transcript, modality: 'CT' }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.findings)) {
        setTranscript(data.findings.join('\n'));
      }
    } catch {
      // Offline fallback
    } finally {
      setStructuring(false);
    }
  };

  const runProsodyAssessment = async () => {
    if (!transcript) return;
    setAssessing(true);
    try {
      const res = await fetch('/api/ai/audio-assessment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, durationSec: 45 }),
      });
      const data = await res.json();
      if (data.success && data.report) {
        setProsodyReport(data.report);
      }
    } catch {
      // Offline fallback
    } finally {
      setAssessing(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground font-headline">Voice Lab</h1>
          <p className="text-xs text-muted-foreground">Microphone calibration, acoustic telemetry, noise gate testing, and clinical macro sandbox</p>
        </div>
        <Badge variant="outline" className="gap-1.5 border-primary/30 text-primary">
          <Volume2 className="w-3.5 h-3.5" />
          Acoustic Engine Ready
        </Badge>
      </div>

      {/* Mic & Waveform Card */}
      <Card className="border-border bg-card text-foreground p-6 text-center shadow-lg">
        <div className="flex flex-col items-center justify-center gap-3">
          <SmartDictationMic
            onTranscript={handleDictatedText}
            size="lg"
            showWaveform
          />
          <p className="text-[11px] text-muted-foreground">
            Real-time phonetic biasing active. Say &ldquo;full stop&rdquo;, &ldquo;comma&rdquo;, &ldquo;new line&rdquo;, or &ldquo;scratch that&rdquo;.
          </p>
        </div>
      </Card>

      {/* Prosody Telemetry */}
      {transcript && (
        <AudioAssessmentCard
          report={prosodyReport}
          isLoading={assessing}
          onRunAssessment={runProsodyAssessment}
        />
      )}

      {/* Transcript Area */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between py-3">
          <CardTitle className="text-sm">Clinical Findings Transcript</CardTitle>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={runStructuringAI}
              isLoading={structuring}
              disabled={!transcript}
              className="gap-1 text-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-primary" /> Structure AI
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTranscript('')} className="gap-1 text-xs text-zinc-400 hover:text-rose-500">
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </Button>
            <Button size="sm" variant="secondary" onClick={copyToClipboard} disabled={!transcript} className="gap-1 text-xs">
              <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy'}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <textarea
            rows={8}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Your spoken clinical dictation will appear here in real-time..."
            className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/50 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-1 focus:ring-primary focus:outline-none leading-relaxed"
          />

          <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <p className="text-[11px] font-medium text-zinc-400 mb-2">Cross-Sectional Macros:</p>
            <div className="flex flex-wrap gap-2">
              {CLINICAL_MACROS.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => setTranscript((prev) => (prev ? prev + '\n' : '') + m.text)}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800 hover:border-primary text-xs text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  + {m.label}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
