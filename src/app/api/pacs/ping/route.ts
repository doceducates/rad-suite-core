import { NextRequest, NextResponse } from 'next/server';
import { testPacsTcpConnection } from '@/services/pacs.service';
import { withAuth } from '@/lib/api-handler';
import { z } from 'zod';

const PingSchema = z.object({
  host: z.string().min(1, 'Host is required'),
  port: z.number().int().min(1).max(65535),
  timeoutMs: z.number().int().min(50).max(3000).optional(),
});

export const POST = withAuth(
  async (req: NextRequest) => {
    const body = await req.json();
    const parsed = PingSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.errors[0].message }, { status: 400 });
    }

    const { host, port, timeoutMs } = parsed.data;
    const result = await testPacsTcpConnection(host, port, timeoutMs || 3000);

    return NextResponse.json({
      success: true,
      reachable: result.reachable,
      latencyMs: result.latencyMs,
      error: result.error,
    });
  },
  {
    roles: ['admin', 'radiologist'],
  }
);
