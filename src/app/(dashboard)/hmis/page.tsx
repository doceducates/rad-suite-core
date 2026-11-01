import { db } from '@/db';
import { hmisSubmissions, studies, patients } from '@/db/schema';
import { eq, desc } from 'drizzle-orm';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';
import { Send, CheckCircle2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HmisCockpit } from '@/components/hmis/hmis-cockpit';

export const dynamic = 'force-dynamic';

export default async function HmisPage() {
  let submissions: any[] = [];
  try {
    submissions = await db
      .select({
        submission: hmisSubmissions,
        study: studies,
        patient: patients,
      })
      .from(hmisSubmissions)
      .innerJoin(studies, eq(studies.id, hmisSubmissions.studyId))
      .innerJoin(patients, eq(patients.id, studies.patientId))
      .orderBy(desc(hmisSubmissions.createdAt))
      .limit(10);
  } catch (err: any) {
    console.warn('[HMIS_PAGE_WARN] Could not query submissions log:', err.message);
    submissions = [];
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            HMIS Punjab Government Integration
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Automated Cross-Sectional CT & MRI Encounter Check-Out & Diagnostic Synching
          </p>
        </div>
        <Badge variant="success" className="gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" /> Target: hmis.punjab.gov.pk
        </Badge>
      </div>

      {/* HMIS Interactive Testing & Staging Cockpit */}
      <HmisCockpit />

      {/* Synchronized Queue Table */}
      <Card>
        <div className="p-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
            HMIS Encounter Transmission Log
          </span>
          <span className="text-[11px] text-zinc-400">
            {submissions.length} Total Hospital Records Synced
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/40 uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">Accession / MRN</th>
                <th className="py-3 px-4">Patient Name</th>
                <th className="py-3 px-4">Target Portal</th>
                <th className="py-3 px-4">Sync Status</th>
                <th className="py-3 px-4">Submitted At</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {submissions.map(({ submission, study, patient }) => (
                <tr key={submission.id} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/30 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{study.accessionNumber}</div>
                    <div className="text-[11px] text-zinc-400 font-mono">{patient.mrNumber}</div>
                  </td>
                  <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100">{patient.fullName}</td>
                  <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400 font-mono text-[11px]">{submission.targetPortal}</td>
                  <td className="py-3 px-4">
                    {submission.status === 'submitted' ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Transmitted
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="gap-1">
                        <Clock className="w-3 h-3" /> Queued
                      </Badge>
                    )}
                  </td>
                  <td className="py-3 px-4 text-zinc-500 text-[11px]">{formatDate(submission.submittedAt || submission.createdAt)}</td>
                  <td className="py-3 px-4 text-right">
                    <Button size="sm" variant="secondary" className="gap-1 text-xs">
                      <Send className="w-3 h-3 text-primary" /> Resync
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
