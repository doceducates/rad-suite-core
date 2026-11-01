import { NextRequest, NextResponse } from 'next/server';
import { getModuleDetails } from '@/services/anatomy.service';
import { withAuth } from '@/lib/api-handler';

export const GET = withAuth<{ code: string }>(
  async (_req: NextRequest, { params }) => {
    const code = params?.code;
    if (!code) {
      return NextResponse.json({ success: false, error: 'Module code is required' }, { status: 400 });
    }
    const mod = getModuleDetails(code);
    if (!mod) {
      return NextResponse.json({ success: false, error: 'Module not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, module: mod });
  }
);
