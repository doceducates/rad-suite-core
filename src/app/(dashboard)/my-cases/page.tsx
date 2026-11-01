import { getCurrentUser } from '@/services/auth.service';
import { getUnifiedWorklist } from '@/services/unified-case.service';
import { Badge } from '@/components/ui/badge';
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
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-on-surface font-headline">
            My Cases
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{total} Cases</Badge>
          <Badge variant="warning">{cases.filter((c) => c.status === 'draft').length} Drafts</Badge>
          <Badge variant="success">
            {cases.filter((c) => c.status === 'final' || c.status === 'finalized').length} Finalized
          </Badge>
          {cases.some((c) => c.priority === 'stat') && (
            <Badge variant="danger" className="animate-pulse ring-1 ring-error">
              {cases.filter((c) => c.priority === 'stat').length} STAT
            </Badge>
          )}
        </div>
      </div>

      {/* Interactive My Cases Table */}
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
