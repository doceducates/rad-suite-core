import { getCurrentUser } from '@/services/auth.service';
import { getDashboardSummary } from '@/services/dashboard.service';
import { telemetryService } from '@/services/telemetry.service';
import { DashboardView } from '@/components/dashboard/dashboard-view';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  const isAdmin = user?.role === 'admin';
  const summary = await getDashboardSummary(user?.id, isAdmin);
  const adminTelemetry =
    isAdmin
      ? await telemetryService.getTelemetrySummary().catch(() => null)
      : null;

  return (
    <DashboardView
      initialData={summary}
      userName={user?.name || 'Radiologist'}
      userRole={user?.role || 'radiologist'}
      userTitle={user?.title || user?.role || 'Radiologist'}
      adminTelemetry={adminTelemetry}
    />
  );
}
