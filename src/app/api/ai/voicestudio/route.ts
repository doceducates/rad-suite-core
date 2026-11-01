// Layer 1 (Transport): VoiceStudio Local CUDA Transcription & Structuring Controller
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-handler';
import {
  checkVoiceStudioHealth,
  transcribeAudioWithVoiceStudio,
} from '@/services/voicestudio-stt.service';
import { processVoiceDictation } from '@/services/ai-dictation-pipeline.service';

export const GET = withAuth(
  async () => {
    const health = await checkVoiceStudioHealth();
    return NextResponse.json({ success: true, ...health });
  },
  { roles: ['admin', 'radiologist', 'resident', 'pgr', 'consultant'] }
);

export const POST = withAuth(
  async (req: NextRequest, context) => {
    const contentType = req.headers.get('content-type') || '';
    let audioBuffer: Buffer | null = null;
    let mimeType = 'audio/wav';
    let modality = 'CT';
    let studyDescription = '';
    let clinicalHistory = '';
    let patientAge = '';
    let patientGender = '';
    let patientName = '';
    let radiologistName = '';
    let autoStructure = true;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('audio') as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: 'Audio file is required in "audio" form field' },
          { status: 400 }
        );
      }
      const arrayBuffer = await file.arrayBuffer();
      audioBuffer = Buffer.from(arrayBuffer);
      mimeType = file.type || 'audio/wav';
      modality = (formData.get('modality') as string) || 'CT';
      studyDescription = (formData.get('studyDescription') as string) || '';
      clinicalHistory = (formData.get('clinicalHistory') as string) || '';
      patientAge = (formData.get('patientAge') as string) || '';
      patientGender = (formData.get('patientGender') as string) || '';
      patientName = (formData.get('patientName') as string) || '';
      radiologistName = (formData.get('radiologistName') as string) || '';
      const autoStrVal = formData.get('autoStructure');
      if (autoStrVal !== null) autoStructure = autoStrVal === 'true';
    } else if (contentType.includes('application/json')) {
      const body = await req.json();
      if (!body.audioBase64) {
        return NextResponse.json(
          { success: false, error: 'audioBase64 is required in JSON payload' },
          { status: 400 }
        );
      }
      const cleanBase64 = body.audioBase64.replace(/^data:audio\/\w+;base64,/, '');
      audioBuffer = Buffer.from(cleanBase64, 'base64');
      mimeType = body.mimeType || 'audio/wav';
      modality = body.modality || 'CT';
      studyDescription = body.studyDescription || '';
      clinicalHistory = body.clinicalHistory || '';
      patientAge = body.patientAge || '';
      patientGender = body.patientGender || '';
      patientName = body.patientName || '';
      radiologistName = body.radiologistName || '';
      if (body.autoStructure !== undefined) autoStructure = Boolean(body.autoStructure);
    } else {
      const arrayBuffer = await req.arrayBuffer();
      if (arrayBuffer.byteLength === 0) {
        return NextResponse.json(
          { success: false, error: 'Empty audio buffer received' },
          { status: 400 }
        );
      }
      audioBuffer = Buffer.from(arrayBuffer);
    }

    if (!audioBuffer || audioBuffer.length === 0) {
      return NextResponse.json({ success: false, error: 'Empty audio data received' }, { status: 400 });
    }

    // 1. VoiceStudio CUDA Speech-to-Text
    const asrResult = await transcribeAudioWithVoiceStudio({
      audioBuffer,
      mimeType,
      modality,
      studyDescription,
      clinicalHistory,
    });

    if (!asrResult.success || !asrResult.text) {
      return NextResponse.json(
        { success: false, error: asrResult.error || 'Speech transcription failed' },
        { status: 502 }
      );
    }

    // 2. Optional MedGemma / Clinical AI Hub Structuring
    let structuredResult = null;
    if (autoStructure) {
      try {
        const clinician =
          radiologistName ||
          (context.user.name ? `${context.user.name} (Radiologist)` : 'Reporting Radiologist');

        structuredResult = await processVoiceDictation({
          rawTranscript: asrResult.text,
          modality,
          studyDescription,
          clinicalHistory,
          patientAge,
          patientGender,
          patientName,
          radiologistName: clinician,
        });
      } catch (err: any) {
        console.warn('[VoiceStudio API] MedGemma structuring failed, returning raw transcript:', err.message);
      }
    }

    return NextResponse.json({
      success: true,
      rawTranscript: asrResult.text,
      structured: structuredResult,
      device: asrResult.device || 'cuda',
      duration: asrResult.duration,
    });
  },
  {
    roles: ['admin', 'radiologist', 'resident', 'pgr', 'consultant'],
    audit: {
      action: 'voicestudio_audio_dictation',
      entityType: 'VoiceDictation',
    },
  }
);
