/**
 * VoiceStudio Local STT Service (Layer 2 - Domain/Services)
 * Interfaces with local CUDA-accelerated VoiceStudio instance on port 3900.
 * Injects modality-specific prompt biasing to optimize radiology speech recognition.
 */
import { config } from '@/lib/config';

export interface VoiceStudioTranscribeOptions {
  audioBuffer: Buffer;
  mimeType?: string;
  modality?: string;
  studyDescription?: string;
  clinicalHistory?: string;
  model?: string;
  baseUrl?: string;
}

export interface VoiceStudioTranscribeResult {
  success: boolean;
  text?: string;
  duration?: number;
  device?: string;
  error?: string;
}

const DEFAULT_VOICESTUDIO_URL = config.voiceStudioUrl || 'http://127.0.0.1:3900';

/**
 * Generates an acoustic conditioning prompt to bias Whisper towards specialized radiology lexicon.
 */
export function buildRadiologyAcousticPrompt(
  modality = 'CT',
  studyDescription?: string,
  clinicalHistory?: string
): string {
  const normModality = modality.toUpperCase();
  const desc = studyDescription ? `Study: ${studyDescription}. ` : '';
  const hist = clinicalHistory ? `Indication: ${clinicalHistory}. ` : '';

  let modalitySpecificTerms = '';
  if (normModality.includes('MR')) {
    modalitySpecificTerms =
      'T1-weighted, T2-weighted, FLAIR, DWI, ADC, gradient echo, contrast enhancement, hyperintense, hypointense, isointense, thecal sac, marrow signal, disc bulge, ligamentum flavum, neural foramina, cauda equina.';
  } else if (normModality.includes('CT')) {
    modalitySpecificTerms =
      'axial, coronal, sagittal, attenuation, Hounsfield units, hypodense, hyperdense, isodense, contrast enhancement, pulmonary vasculature, main PA patent, embolus, thrombus, parenchymal, consolidation, effusion, lymphadenopathy, calvarium.';
  } else if (normModality.includes('X-RAY') || normModality.includes('XR')) {
    modalitySpecificTerms =
      'cardiothoracic ratio, costophrenic angles, infiltrates, opacity, lucency, fracture, subluxation, osteopenia, cortical alignment.';
  } else {
    modalitySpecificTerms =
      'echogenicity, hypoechoic, hyperechoic, acoustic shadowing, through transmission, doppler flow, parenchymal.';
  }

  return (
    `Radiology examination dictation. Modality: ${normModality}. ${desc}${hist}` +
    `Anatomical terminology: ${modalitySpecificTerms}`
  ).trim();
}

/**
 * Checks if the local VoiceStudio backend is active and which GPU device is handling inference.
 */
export async function checkVoiceStudioHealth(overrideUrl?: string): Promise<{
  isRunning: boolean;
  device?: string;
  version?: string;
  error?: string;
}> {
  const targetUrl = overrideUrl || DEFAULT_VOICESTUDIO_URL;
  try {
    const res = await fetch(`${targetUrl}/health`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = await res.json();
      return {
        isRunning: true,
        device: data.device || 'CUDA',
        version: data.version,
      };
    }
    return { isRunning: false, error: `VoiceStudio returned HTTP ${res.status}` };
  } catch (err: any) {
    return { isRunning: false, error: err.message || 'VoiceStudio offline on port 3900' };
  }
}

/**
 * Dispatches an audio buffer to VoiceStudio's CUDA-accelerated Whisper transcription endpoint.
 */
export async function transcribeAudioWithVoiceStudio(
  options: VoiceStudioTranscribeOptions
): Promise<VoiceStudioTranscribeResult> {
  const {
    audioBuffer,
    mimeType = 'audio/wav',
    modality,
    studyDescription,
    clinicalHistory,
    model = 'whisper-1',
    baseUrl = DEFAULT_VOICESTUDIO_URL,
  } = options;

  if (!audioBuffer || audioBuffer.length === 0) {
    return { success: false, error: 'Empty audio buffer provided' };
  }

  const prompt = buildRadiologyAcousticPrompt(modality, studyDescription, clinicalHistory);
  const ext = mimeType.includes('webm') ? 'webm' : 'wav';
  const boundary = `----VoiceStudioBoundary${Date.now()}`;

  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--\r\n`;

  const headerPart =
    `${delimiter}Content-Disposition: form-data; name="model"\r\n\r\n${model}` +
    `${delimiter}Content-Disposition: form-data; name="prompt"\r\n\r\n${prompt}` +
    `${delimiter}Content-Disposition: form-data; name="file"; filename="dictation.${ext}"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;

  const headerBuffer = Buffer.from(headerPart, 'utf-8');
  const footerBuffer = Buffer.from(closeDelimiter, 'utf-8');
  const bodyBuffer = Buffer.concat([headerBuffer, audioBuffer, footerBuffer]);

  try {
    const res = await fetch(`${baseUrl}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': bodyBuffer.length.toString(),
      },
      body: bodyBuffer,
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        success: false,
        error: `VoiceStudio error (HTTP ${res.status}): ${errText || res.statusText}`,
      };
    }

    const data = await res.json();
    return {
      success: true,
      text: (data.text || '').trim(),
      duration: data.duration,
      device: 'cuda',
    };
  } catch (err: any) {
    return {
      success: false,
      error: `Failed connecting to VoiceStudio: ${err.message || 'Timeout/Network error'}`,
    };
  }
}
