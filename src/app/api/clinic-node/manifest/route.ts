import { NextRequest, NextResponse } from 'next/server';
import { getClinicScriptManifest } from '@/services/clinic-node-manifest.service';
import { isClinicOrSessionAuthorized } from '@/lib/clinic-node-auth';

export async function GET(req: NextRequest) {
  try {
    if (!(await isClinicOrSessionAuthorized(req))) {
      return NextResponse.json({ success: false, error: 'Unauthorized clinic token' }, { status: 401 });
    }

    const manifest = getClinicScriptManifest();
    return NextResponse.json({ success: true, ...manifest });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Failed to retrieve manifest' }, { status: 500 });
  }
}
