import { NextRequest } from 'next/server';
import { authenticateRequest, safeTimingEqual } from '@/lib/auth-guard';

/**
 * Validates the shared clinic node secret from Authorization Bearer or x-clinic-token.
 * Development fallback is strictly disabled when NODE_ENV === 'production'.
 */
export function isClinicTokenAuthorized(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerToken = (req.headers.get('x-clinic-token') || '').trim();
  const configuredSecret = process.env.CLINIC_NODE_SECRET?.trim();

  const expectedSecret =
    configuredSecret && configuredSecret.length > 0
      ? configuredSecret
      : process.env.NODE_ENV === 'production'
        ? ''
        : 'clinic-secret-token';

  if (!expectedSecret) {
    return false;
  }

  return (
    (token.length > 0 && safeTimingEqual(token, expectedSecret)) ||
    (headerToken.length > 0 && safeTimingEqual(headerToken, expectedSecret))
  );
}

/**
 * Authorizes either a valid clinic node token or a cryptographically verified user session.
 */
export async function isClinicOrSessionAuthorized(req: NextRequest): Promise<boolean> {
  if (isClinicTokenAuthorized(req)) {
    return true;
  }
  const authResult = await authenticateRequest(req);
  return 'user' in authResult;
}
