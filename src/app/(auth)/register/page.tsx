import React from 'react';
import { headers } from 'next/headers';
import { config } from '@/lib/config';
import { AtlasRegisterView } from '@/components/auth/atlas-register-view';
import { ClinicianRegisterForm } from '@/components/auth/clinician-register-form';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  const headerList = await headers();
  const host = (headerList.get('host') || '').toLowerCase();
  const isAtlas = host.includes('atlas') || config.isAtlasMode;

  if (isAtlas) {
    return <AtlasRegisterView />;
  }

  return <ClinicianRegisterForm />;
}
