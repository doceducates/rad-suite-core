import { NextResponse } from 'next/server';
import { getModules } from '@/services/anatomy.service';
import { withAuth } from '@/lib/api-handler';

export const GET = withAuth(async () => {
  const modules = getModules();
  return NextResponse.json({ success: true, modules });
});
