import { NextRequest, NextResponse } from 'next/server';
import { searchStructures } from '@/services/anatomy.service';
import { withAuth } from '@/lib/api-handler';

export const GET = withAuth(
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q') || '';
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const structures = searchStructures(q, limit);
    return NextResponse.json({ success: true, structures });
  }
);
