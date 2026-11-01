import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-handler';
import { getUserHmisCredentials } from '@/services/auth.service';
import { getGatewayHeaders } from '@/services/hmis/hmis-gateway-client.service';
import { config } from '@/lib/config';

/**
 * POST /api/hmis/logout
 * Gracefully terminates and logs out the active HMIS portal session
 * so other devices can log in without single-device conflicts.
 */
export const POST = withAuth(
  async (_req: NextRequest, { user }) => {
    try {
      const gatewayUrl = config.hmisGatewayUrl;
      if (!gatewayUrl) {
        return NextResponse.json(
          { success: false, error: 'HMIS Gateway is not configured or disabled.' },
          { status: 503 }
        );
      }
      const creds = await getUserHmisCredentials(user?.id);
      const headers = getGatewayHeaders(creds);

      const res = await fetch(`${gatewayUrl}/api/auth/logout`, {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      return NextResponse.json(data, { status: res.ok ? 200 : 500 });
    } catch (err: any) {
      return NextResponse.json(
        { success: false, error: `Failed to disconnect HMIS session: ${err.message}` },
        { status: 500 }
      );
    }
  },
  {
    roles: ['admin', 'radiologist', 'resident'],
    audit: {
      action: 'hmis_portal_logout',
      entityType: 'UserSession',
      details: 'User triggered explicit logout of HMIS portal automated session',
    },
  }
);
