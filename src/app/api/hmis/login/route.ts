import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-handler';
import { config } from '@/lib/config';
import { getGatewayHeaders } from '@/services/hmis/hmis-gateway-client.service';

/**
 * POST /api/hmis/login
 * Proxies login and test authentication to the HMIS gateway
 * using centralized environment config and API_SECRET_KEY headers.
 */
export const POST = withAuth(
  async (req: NextRequest) => {
    try {
      const gatewayUrl = config.hmisGatewayUrl;
      if (!gatewayUrl) {
        return NextResponse.json(
          { success: false, error: 'HMIS Gateway is not configured or disabled.' },
          { status: 503 }
        );
      }
      const body = await req.json().catch(() => ({}));
      const headers = getGatewayHeaders({
        username: body.username,
        password: body.password,
        hospitalId: body.hospitalId,
      });

      const res = await fetch(`${gatewayUrl}/api/auth/login`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });

      const data = await res.json();
      return NextResponse.json(data, { status: res.ok ? 200 : res.status });
    } catch (err: any) {
      return NextResponse.json(
        { success: false, error: `Gateway authentication error: ${err.message}` },
        { status: 500 }
      );
    }
  },
  {
    roles: ['admin', 'radiologist', 'resident', 'consultant', 'pgr'],
    audit: {
      action: 'hmis_portal_login_test',
      entityType: 'UserSession',
      details: 'User tested authentication against HMIS portal via gateway',
    },
  }
);
