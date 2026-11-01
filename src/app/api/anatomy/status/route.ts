import { NextResponse } from 'next/server';
import { getAnatomyStatus } from '@/services/anatomy.service';

export async function GET() {
  const status = getAnatomyStatus();
  return NextResponse.json({ success: true, ...status });
}
