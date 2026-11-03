// Layer 1 (Transport/Page): My Cases Clinical Reporting Workstation Route (<30 lines)
import { getCurrentUser } from '@/services/auth.service';
import { getUnifiedWorklist } from '@/services/unified-case.service';
import { MyCasesTable } from '@/components/my-cases/my-cases-table';

export const dynamic = 'force-dynamic';

export default async function MyCasesPage() {
  const user = await getCurrentUser();
  const { total, cases, stats } = await getUnifiedWorklist({
    assignedTo: 'me',
    dateRange: 'shift',
    limit: 25,
    page: 1,
    currentUserId: user?.id,
  });

  return (
    <div className="space-y-2.5 max-w-7xl mx-auto">
      <MyCasesTable
        initialCases={cases}
        initialTotal={total}
        initialStats={stats}
        currentUserId={user?.id}
        currentUserName={user?.name}
      />
    </div>
  );
}
