'use client';

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileDown,
  FileEdit,
  Phone,
  CreditCard,
  User,
  Building,
  Loader2,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import type { HmisPublishedReport } from '@/services/hmis/hmis-models';

interface WorklistPatientTracerProps {
  searchQuery: string;
  onOpenReportModal?: (study: any) => void;
  onSelectPrior?: (report: HmisPublishedReport) => void;
}

export function WorklistPatientTracer({
  searchQuery,
  onOpenReportModal,
  onSelectPrior,
}: WorklistPatientTracerProps) {
  const [tracing, setTracing] = useState(false);
  const [traceData, setTraceData] = useState<{
    published?: HmisPublishedReport | null;
    allPublished?: HmisPublishedReport[];
    trackingRecord?: any | null;
    tatRecord?: any | null;
    queryType: 'accession' | 'mrn' | 'other';
  } | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const cleanQuery = searchQuery?.trim() || '';
  const isLikelyIdentifier = /^\d{5,16}$/.test(cleanQuery);

  const runSmartTrace = async () => {
    if (!cleanQuery) return;
    setTracing(true);
    setTraceData(null);

    const isMrn = cleanQuery.length >= 13;
    const isAcc = !isMrn && /^\d{5,12}$/.test(cleanQuery);
    const queryType = isMrn ? 'mrn' : isAcc ? 'accession' : 'other';

    try {
      // Step 1: Check Published Reports First (All-time archive, no 30-day limit!)
      const pubParams = new URLSearchParams();
      if (queryType === 'accession') pubParams.set('accession', cleanQuery);
      else pubParams.set('mrn', cleanQuery);

      const pubRes = await fetch(`/api/hmis/published?${pubParams.toString()}`);
      const pubJson = await pubRes.json();
      const records: HmisPublishedReport[] = pubJson?.data?.records || [];
      const primaryPublished = records[0] || null;

      // Step 2: Check Tracking List (Intake & Radiographer Ack queue)
      const trackParams = new URLSearchParams();
      if (queryType === 'accession') trackParams.set('accession', cleanQuery);
      else trackParams.set('mrn', cleanQuery);

      const trackRes = await fetch(`/api/hmis/tracking-list?${trackParams.toString()}`);
      const trackJson = await trackRes.json();
      const trackingRecord = trackJson?.data?.records?.[0] || null;

      setTraceData({
        published: primaryPublished,
        allPublished: records,
        trackingRecord,
        queryType,
      });
    } catch (err) {
      console.error('Smart trace error:', err);
    } finally {
      setTracing(false);
    }
  };

  useEffect(() => {
    if (isLikelyIdentifier) {
      runSmartTrace();
    } else {
      setTraceData(null);
    }
  }, [cleanQuery]);

  if (!isLikelyIdentifier && !traceData) return null;

  const pub = traceData?.published;
  const track = traceData?.trackingRecord;
  const isPendingAck = track?.isPendingAcknowledgment ?? false;
  const isAcked = track?.isAcknowledged ?? Boolean(pub || track?.radiographer);
  const isPerformed = track?.isPerformed ?? Boolean(pub);
  const isPublished = Boolean(pub);

  const patientName = pub?.patientName || track?.patientName || 'Patient';
  const mrn = pub?.mrn || track?.mrn || cleanQuery;
  const accession = pub?.accession || track?.accession || cleanQuery;
  const phone = track?.contact || '';
  const cnic = pub?.cnic || track?.cnic || '';

  return (
    <Card className="p-3 mb-3 border-primary/30 bg-primary/5 shadow-xs transition-all">
      <div className="flex items-center justify-between border-b border-outline-variant/40 pb-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary animate-pulse" />
          <span className="font-bold text-xs text-on-surface">
            Smart Patient Journey Tracer
          </span>
          <Badge variant="outline" className="text-[10px] font-mono py-0">
            {traceData?.queryType.toUpperCase()}: {cleanQuery}
          </Badge>
          {tracing && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary ml-1" />}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[10px] text-secondary hover:text-on-surface"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </Button>
        </div>
      </div>

      {!collapsed && (
        <div className="pt-2 space-y-3">
          {/* Patient Header Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-on-surface">{patientName}</span>
              <span className="text-secondary font-mono">MRN: {mrn}</span>
              {accession && <span className="text-secondary font-mono">Acc: {accession}</span>}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-secondary">
              {phone && (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono font-medium">
                  <Phone className="w-3 h-3" /> {phone}
                </span>
              )}
              {cnic && (
                <span className="flex items-center gap-1 font-mono">
                  <CreditCard className="w-3 h-3" /> CNIC: {cnic}
                </span>
              )}
            </div>
          </div>

          {/* 4-Step Interactive Lifecycle Waterfall */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
            {/* Step 1: Order & Intake */}
            <div className="p-2 rounded-lg bg-surface-container border border-outline-variant/60 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-on-surface">1. Order Intake</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              </div>
              <div className="text-[10px] text-secondary line-clamp-1">
                {pub?.doctor || track?.orderingDoctor || 'Ordered & Received'}
              </div>
              <div className="text-[10px] text-secondary/80">
                {pub?.clinic || track?.department || 'Radiology Dept'}
              </div>
            </div>

            {/* Step 2: Radiographer Status */}
            <div
              className={`p-2 rounded-lg border space-y-1 ${
                isPendingAck
                  ? 'bg-rose-500/10 border-rose-500/40 text-rose-500'
                  : isAcked
                  ? 'bg-surface-container border-outline-variant/60'
                  : 'bg-surface-container-low/40 border-outline-variant/30 text-secondary'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold">2. Tech Ack</span>
                {isPendingAck ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500 animate-bounce" />
                ) : isAcked ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-secondary" />
                )}
              </div>
              <div className="text-[10px] font-medium">
                {isPendingAck
                  ? '⚠️ PENDING ACK'
                  : track?.radiographer || (isAcked ? 'Acknowledged' : 'Awaiting Ack')}
              </div>
              <div className="text-[10px] text-secondary/80">
                {track?.room || pub?.room || 'Scan Room'}
              </div>
            </div>

            {/* Step 3: Add Result & Draft */}
            <div className="p-2 rounded-lg bg-surface-container border border-outline-variant/60 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-on-surface">3. Reporting</span>
                {isPublished ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <FileEdit className="w-3.5 h-3.5 text-primary" />
                )}
              </div>
              <div className="text-[10px] text-secondary">
                {isPublished ? 'Report Completed' : 'Ready for Reporting'}
              </div>
              <div className="text-[10px] text-secondary/80">
                {pub?.studyTitle || track?.testType || 'Diagnostic Scan'}
              </div>
            </div>

            {/* Step 4: Published & Signed PDF */}
            <div
              className={`p-2 rounded-lg border space-y-1 ${
                isPublished
                  ? 'bg-emerald-500/10 border-emerald-500/40'
                  : 'bg-surface-container-low/40 border-outline-variant/30'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-on-surface">4. Published</span>
                {isPublished ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-secondary" />
                )}
              </div>
              <div className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                {isPublished ? `Dr: ${pub?.doctor || 'Verified'}` : 'Not Published'}
              </div>
              {pub?.pdfEncodedId && (
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full h-5 text-[10px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold p-0"
                  onClick={() =>
                    window.open(`/api/hmis/published/pdf/${encodeURIComponent(pub.pdfEncodedId!)}`, '_blank')
                  }
                >
                  <FileDown className="w-2.5 h-2.5" /> Official PDF
                </Button>
              )}
            </div>
          </div>

          {/* Historical Priors Counter (if searching by MRN) */}
          {traceData?.allPublished && traceData.allPublished.length > 1 && (
            <div className="flex items-center justify-between p-2 rounded-md bg-surface-container-high/40 text-[11px]">
              <span className="text-secondary">
                Patient has <strong className="text-on-surface">{traceData.allPublished.length}</strong> total historical published studies on file.
              </span>
              <span className="text-[10px] text-primary font-medium">Bypasses 30-day window</span>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
