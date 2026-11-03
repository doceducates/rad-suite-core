// Layer 1 (Transport/Page): HMIS Worklist Cockpit Route (<30 lines)
import { getUnifiedWorklist } from '@/services/unified-case.service';
import { WorklistTable } from '@/components/worklist/worklist-table';

export const dynamic = 'force-dynamic';

export default async function WorklistPage() {
  const { total, cases, stats } = await getUnifiedWorklist({ limit: 25, page: 1, dateRange: 'shift' });

  return (
    <div className="space-y-2.5 max-w-7xl mx-auto">
      <WorklistTable
        initialCases={cases}
        initialTotal={total}
        initialStats={stats}
      />
    </div>
  );
}
