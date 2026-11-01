import { NextRequest, NextResponse } from 'next/server';
import { getSliceAnnotations } from '@/services/anatomy.service';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sliceId: string }> }
) {
  const { sliceId } = await params;
  const idNum = parseInt(sliceId, 10);
  if (isNaN(idNum)) {
    return NextResponse.json({ success: false, error: 'Invalid slice ID' }, { status: 400 });
  }
  const data = getSliceAnnotations(idNum);
  return NextResponse.json({ success: true, ...data });
}
