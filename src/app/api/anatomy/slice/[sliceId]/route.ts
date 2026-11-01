import { NextRequest, NextResponse } from 'next/server';
import { getSliceAnnotations } from '@/services/anatomy.service';
import { withAuth } from '@/lib/api-handler';

export const GET = withAuth<{ sliceId: string }>(
  async (_req: NextRequest, { params }) => {
    const rawId = params?.sliceId;
    if (!rawId) {
      return NextResponse.json({ success: false, error: 'Slice ID is required' }, { status: 400 });
    }
    const idNum = parseInt(rawId, 10);
    if (isNaN(idNum)) {
      return NextResponse.json({ success: false, error: 'Invalid slice ID' }, { status: 400 });
    }
    const data = getSliceAnnotations(idNum);
    return NextResponse.json({ success: true, ...data });
  }
);
