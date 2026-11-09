import React from 'react';
import { headers } from 'next/headers';
import { config } from '@/lib/config';
import { AtlasLoginView } from '@/components/auth/atlas-login-view';
import { ClinicianLoginForm } from '@/components/auth/clinician-login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const headerList = await headers();
  const host = (headerList.get('host') || '').toLowerCase();
  const isAtlas = host.includes('atlas') || config.isAtlasMode;

  if (isAtlas) {
    return <AtlasLoginView />;
  }

  return <ClinicianLoginForm />;
}
