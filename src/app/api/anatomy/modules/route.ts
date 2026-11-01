import { NextResponse } from 'next/server';
import { getModules } from '@/services/anatomy.service';

export async function GET() {
  const modules = getModules();
  return NextResponse.json({ success: true, modules });
}
