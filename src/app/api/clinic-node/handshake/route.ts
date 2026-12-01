import { NextRequest, NextResponse } from 'next/server';
import { handshakeClinicNode } from '@/services/clinic-node-registration.service';
import { isClinicOrSessionAuthorized } from '@/lib/clinic-node-auth';
import { z } from 'zod';

const HandshakeSchema = z.object({
  hostname: z.string().optional(),
  machineGuid: z.string().optional(),
  macAddresses: z.array(z.string()).optional(),
  lanIp: z.string().optional(),
  platform: z.string().optional(),
  scriptVersion: z.string().optional(),
  requestedNodeId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    if (!(await isClinicOrSessionAuthorized(req))) {
      return NextResponse.json({ success: false, error: 'Unauthorized clinic token' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = HandshakeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.errors[0]?.message || 'Invalid handshake payload' },
        { status: 400 }
      );
    }

    const result = await handshakeClinicNode(parsed.data);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Handshake failed' }, { status: 500 });
  }
}
