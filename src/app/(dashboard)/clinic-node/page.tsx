import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function ClinicNodeRedirectPage() {
  redirect('/settings?tab=clinic-node');
}
