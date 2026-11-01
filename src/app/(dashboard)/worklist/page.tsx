import { getUnifiedWorklist } from '@/services/unified-case.service';
import { Badge } from '@/components/ui/badge';
import { WorklistTable } from '@/components/worklist/worklist-table';

export const dynamic = 'force-dynamic';

export default async function WorklistPage() {
  const { total, cases, stats } = await getUnifiedWorklist({ limit: 25, page: 1, dateRange: 'shift' });

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-on-surface font-headline">
            Hospital Worklist
          </h1>
          <p className="text-xs text-secondary mt-0.5">
            Clinical reporting queue, HMIS patients, and comprehensive patient archive logbook
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            {stats.total} Total Cases
          </Badge>
          <Badge variant="warning">{stats.draftCount} Pending / Draft</Badge>
          <Badge variant="success">{stats.finalCount} Finalized</Badge>
          {stats.statCount > 0 && (
            <Badge variant="danger" className="animate-pulse ring-1 ring-error">
              {stats.statCount} STAT Emergency
            </Badge>
          )}
        </div>
      </div>

      {/* Interactive Filterable Worklist Table with Pagination */}
      <WorklistTable
        initialCases={cases}
        initialTotal={total}
        initialStats={stats}
      />
    </div>
  );
}
