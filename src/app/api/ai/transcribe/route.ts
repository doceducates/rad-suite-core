import { NextResponse } from 'next/server';
import { z } from 'zod';
import { correctAndStructureTranscript } from '@/services/gemini.service';
import { withAuth } from '@/lib/api-handler';

const TranscribeSchema = z.object({
  text: z.string().min(1, 'Transcript text is required'),
  modality: z.string().optional(),
});

export const POST = withAuth(
  async (req) => {
    const body = await req.json();
    const parsed = TranscribeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.errors[0].message }, { status: 400 });
    }

    const { text, modality } = parsed.data;
    const findings = await correctAndStructureTranscript(text, modality || 'CT');

    return NextResponse.json({ success: true, findings });
  },
  {
    roles: ['admin', 'radiologist', 'resident'],
    audit: {
      action: 'ai_transcribe',
      entityType: 'VoiceDictation',
    },
  }
);
