import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getCurrentUser } from '@/services/auth.service';
import { rbacService } from '@/services/rbac.service';
import { config } from '@/lib/config';
import { BatchReportingHub } from '@/components/batch/batch-reporting-hub';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Rapid Scribe',
  description: 'High-throughput continuous multi-patient dictation and rapid scribe workstation',
};

export default async function RapidScribePage() {
  const headerList = await headers();
  const host = (headerList.get('host') || '').toLowerCase();
  const isAtlas = host.includes('atlas') || config.isAtlasMode;
  const user = await getCurrentUser();

  if (isAtlas || !rbacService.canAccessScreen(user, 'batch')) {
    redirect('/dashboard');
  }

  return <BatchReportingHub />;
}
