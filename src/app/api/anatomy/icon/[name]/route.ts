import { NextRequest, NextResponse } from 'next/server';
import { getIconImageBuffer } from '@/services/anatomy.service';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const buffer = getIconImageBuffer(name);
  if (!buffer) {
    return NextResponse.json({ error: 'Icon not found' }, { status: 404 });
  }

  const isSvg = name.endsWith('.svg') || (buffer.length > 4 && buffer.toString('utf-8', 0, 10).includes('<svg'));
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': isSvg ? 'image/svg+xml' : 'image/png',
      'Content-Length': buffer.length.toString(),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
