'use client';

import { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { parseVoiceCommands } from '@/services/smart-dictation.service';
import { playRecordingInterruptedSound, stopTitleAlert } from '@/services/sound.service';
import { LottieWaveform } from '@/components/ui/lottie-waveform';
import { notify } from '@/services/notification.service';
import { cn } from '@/lib/utils';

interface SmartDictationMicProps {
  onTranscript: (cleanedText: string, action?: string) => void;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  showWaveform?: boolean;
}

export function SmartDictationMic({
  onTranscript,
  className,
  size = 'sm',
  showWaveform = false,
}: SmartDictationMicProps) {
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const intentionalStopRef = useRef(false);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        intentionalStopRef.current = true;
        recognitionRef.current.stop();
      }
      stopTitleAlert();
    };
  }, []);

  const toggleRecording = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      notify.warning('Speech recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
      return;
    }

    if (isRecording) {
      intentionalStopRef.current = true;
      if (recognitionRef.current) recognitionRef.current.stop();
      setIsRecording(false);
      return;
    }

    intentionalStopRef.current = false;
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';

    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          const raw = e.results[i][0].transcript;
          const parsed = parseVoiceCommands(raw);
          if (parsed.remainingText || parsed.action !== 'NONE') {
            onTranscript(parsed.remainingText, parsed.action);
          }
        }
      }
    };

    rec.onerror = (e: any) => {
      console.warn('Speech recognition error:', e.error);
      if (!intentionalStopRef.current) {
        playRecordingInterruptedSound();
      }
    };

    rec.onend = () => {
      if (!intentionalStopRef.current && isRecording) {
        playRecordingInterruptedSound();
      }
      setIsRecording(false);
    };

    rec.start();
    recognitionRef.current = rec;
    setIsRecording(true);
  };

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Button
        size={size}
        variant={isRecording ? 'danger' : 'secondary'}
        onClick={toggleRecording}
        className={cn(
          'gap-1.5 transition-all shadow-sm',
          isRecording ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse' : 'border-zinc-200 dark:border-zinc-700'
        )}
        title={isRecording ? 'Click to stop voice dictation' : 'Click to start hands-free voice dictation'}
      >
        {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-primary" />}
        <span>{isRecording ? 'Stop Dictating' : 'Voice Dictate'}</span>
      </Button>

      {showWaveform && isRecording && (
        <div className="flex items-center gap-1 px-2 py-0.5 bg-zinc-900 rounded-md border border-primary/30">
          <Volume2 className="w-3.5 h-3.5 text-primary animate-pulse shrink-0" />
          <LottieWaveform active={isRecording} className="w-20 h-5" />
        </div>
      )}
    </div>
  );
}
