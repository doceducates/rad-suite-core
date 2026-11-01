import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/services/auth.service';
import { DashboardLayoutShell } from '@/components/layout/dashboard-layout-shell';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  if (!user) {
    redirect('/login');
  }

  // Alpha Gating Check: Waitlisted or pending users cannot access dashboard screens
  if (user.status === 'waitlisted' || user.status === 'pending_invite') {
    redirect('/pending-access');
  }

  if (user.status === 'suspended') {
    redirect('/pending-access?status=suspended');
  }

  return (
    <DashboardLayoutShell user={user}>
      {children}
    </DashboardLayoutShell>
  );
}
