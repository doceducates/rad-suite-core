import { NextRequest, NextResponse } from 'next/server';
import { getModuleDetails } from '@/services/anatomy.service';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;
  const mod = getModuleDetails(code);
  if (!mod) {
    return NextResponse.json({ success: false, error: 'Module not found' }, { status: 404 });
  }
  return NextResponse.json({ success: true, module: mod });
}
