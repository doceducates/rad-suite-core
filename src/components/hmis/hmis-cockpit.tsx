'use client';

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Cpu, Users, Search, FileEdit, Activity, Settings2, Play, Loader2, LogOut, FileCheck } from 'lucide-react';
import { HmisWorklistPanel, type WorklistPatientRecord } from './hmis-worklist-panel';
import { HmisSearchPanel } from './hmis-search-panel';
import { HmisPublishedPanel } from './hmis-published-panel';
import { HmisResultComposer, type ComposerStudyData } from './hmis-result-composer';
import { HmisMilestoneTracker } from './hmis-milestone-tracker';
import { HmisGatewayMonitor } from './hmis-gateway-monitor';
import { HmisSessionAlert } from './hmis-session-alert';

type ActiveTab = 'worklist' | 'search' | 'published' | 'composer' | 'tracker' | 'gateway';

export function HmisCockpit() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('worklist');
  const [stagedStudy, setStagedStudy] = useState<ComposerStudyData | null>(null);
  const [trackingAccession, setTrackingAccession] = useState('');
  const [trackingMrn, setTrackingMrn] = useState('');
  const [collisionMessage, setCollisionMessage] = useState<string | null>(null);

  const [gatewayStatus, setGatewayStatus] = useState<{
    online: boolean;
    starting: boolean;
    pid?: number | null;
    startedAt?: string | null;
    safetyMode?: string;
    activeSessions?: number;
  }>({ online: false, starting: false });
  const [launching, setLaunching] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogoutHmis = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/hmis/logout', { method: 'POST' });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('hmis-status-changed'));
      }
      await checkStatus();
    } catch (e: any) {
      console.error('Logout failed:', e);
    } finally {
      setLoggingOut(false);
    }
  };

  const checkStatus = async () => {
    try {
      const res = await fetch('/api/hmis/status');
      const data = await res.json();
      if (data.success) {
        setGatewayStatus({
          online: !!data.online,
          starting: !!data.starting,
          pid: data.pid,
          startedAt: data.startedAt,
          safetyMode: data.safetyMode,
          activeSessions: Number(data.activeSessions) || 0,
        });
      }
    } catch {
      setGatewayStatus({ online: false, starting: false, activeSessions: 0 });
    }
  };

  useEffect(() => {
    checkStatus();
    const handleEvent = () => checkStatus();
    window.addEventListener('hmis-status-changed', handleEvent);
    const interval = setInterval(checkStatus, 10000);
    return () => {
      window.removeEventListener('hmis-status-changed', handleEvent);
      clearInterval(interval);
    };
  }, []);

  const handleLaunchGateway = async () => {
    setLaunching(true);
    try {
      const res = await fetch('/api/hmis/status', { method: 'POST' });
      await res.json();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('hmis-status-changed'));
      }
      await checkStatus();
    } catch (e: any) {
      console.error('Launch failed:', e);
    } finally {
      setLaunching(false);
    }
  };

  const handleStageStudy = (study: WorklistPatientRecord) => {
    setStagedStudy({
      patientName: study.patientName,
      mrn: study.mrn,
      accession: study.accession || '',
      investigationId: study.investigationId,
      cpt: study.cpt,
      modality: study.modality,
    });
    setActiveTab('composer');
  };

  const handleStageFromSearch = (pat: {
    mrn: string;
    patientName: string;
    accession: string;
    investigationId?: string;
    cpt?: string;
    modality?: string;
    existingHistory?: string;
  }) => {
    setStagedStudy({
      patientName: pat.patientName,
      mrn: pat.mrn,
      accession: pat.accession,
      investigationId: pat.investigationId,
      cpt: pat.cpt,
      modality: pat.modality,
      clinicalHistory: pat.existingHistory,
    });
    setActiveTab('composer');
  };

  const handleTrackAccession = (acc: string, m?: string) => {
    setTrackingAccession(acc);
    if (m) setTrackingMrn(m);
    setActiveTab('tracker');
  };

  return (
    <div className="space-y-4">
      {/* Cockpit Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-card border border-outline-variant/40">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant={gatewayStatus.online ? 'success' : 'danger'}
            className="gap-1.5 text-xs py-1"
          >
            <Cpu className={`w-3.5 h-3.5 ${gatewayStatus.online ? 'animate-pulse text-emerald-400' : 'text-rose-400'}`} />
            {gatewayStatus.online ? 'Gateway Microservice Online (Port 8080)' : 'Gateway Offline'}
          </Badge>

          <Badge variant="warning" className="text-[11px] py-0.5">
            🔒 Safe Testing Mode (Draft Only)
          </Badge>

          {stagedStudy && (
            <Badge variant="outline" className="text-[11px] py-0.5 font-mono text-primary border-primary/30">
              Staged: {stagedStudy.patientName} ({stagedStudy.accession || stagedStudy.mrn})
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {gatewayStatus.online && (gatewayStatus.activeSessions ?? 0) > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleLogoutHmis}
              disabled={loggingOut}
              className="h-7 text-xs gap-1.5 border-rose-500/40 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 shadow-xs animate-pulse"
              title="Active portal session locked. Click to release and log out so other devices can access."
            >
              {loggingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
              Release Session ({gatewayStatus.activeSessions} Active)
            </Button>
          )}

          {gatewayStatus.online && (gatewayStatus.activeSessions ?? 0) === 0 && (
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className="text-xs py-0.5 px-2.5 text-emerald-400 border-emerald-500/30 bg-emerald-500/10 flex items-center gap-1.5 font-normal"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Portal Standby (No Lock)
              </Badge>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleLogoutHmis}
                disabled={loggingOut}
                className="h-6 text-[11px] px-2 text-secondary hover:text-rose-400"
                title="Force-release any external session lock if another computer is blocked"
              >
                Force Release
              </Button>
            </div>
          )}

          {!gatewayStatus.online && (
            <Button
              size="sm"
              onClick={handleLaunchGateway}
              disabled={launching}
              className="h-7 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {launching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              Launch HMIS Gateway
            </Button>
          )}
        </div>
      </div>

      {/* Session Conflict Notification Banner */}
      {collisionMessage && (
        <HmisSessionAlert
          message={collisionMessage}
          onReleased={async () => {
            setCollisionMessage(null);
            await checkStatus();
          }}
          onDismiss={() => setCollisionMessage(null)}
        />
      )}

      {/* Cockpit Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-outline-variant/30 text-xs">
        <Button
          size="sm"
          variant={activeTab === 'worklist' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('worklist')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <Users className="w-3.5 h-3.5" /> Proceeded Patients Worklist
        </Button>

        <Button
          size="sm"
          variant={activeTab === 'search' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('search')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <Search className="w-3.5 h-3.5" /> Intelligent Search
        </Button>

        <Button
          size="sm"
          variant={activeTab === 'published' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('published')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <FileCheck className="w-3.5 h-3.5" /> Published Reports
        </Button>

        <Button
          size="sm"
          variant={activeTab === 'composer' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('composer')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <FileEdit className="w-3.5 h-3.5" /> Result Composer & Staging
        </Button>

        <Button
          size="sm"
          variant={activeTab === 'tracker' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('tracker')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <Activity className="w-3.5 h-3.5" /> 9-Stage Milestone Tracker
        </Button>

        <Button
          size="sm"
          variant={activeTab === 'gateway' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('gateway')}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <Settings2 className="w-3.5 h-3.5" /> Gateway Diagnostics & Auth
        </Button>
      </div>

      {/* Tab Panels */}
      <div>
        {activeTab === 'worklist' && (
          <HmisWorklistPanel
            onStageStudy={handleStageStudy}
            onTrackAccession={(acc) => handleTrackAccession(acc)}
            disabled={!gatewayStatus.online}
          />
        )}

        {activeTab === 'search' && (
          <HmisSearchPanel
            onSelectPatient={handleStageFromSearch}
            onTrackAccession={(acc, m) => handleTrackAccession(acc, m)}
            onSessionCollision={(msg) => setCollisionMessage(msg)}
            disabled={!gatewayStatus.online}
          />
        )}

        {activeTab === 'published' && (
          <HmisPublishedPanel
            onTrackAccession={(acc, m) => handleTrackAccession(acc, m)}
            onSessionCollision={(msg) => setCollisionMessage(msg)}
            disabled={!gatewayStatus.online}
          />
        )}

        {activeTab === 'composer' && (
          <HmisResultComposer
            stagedStudy={stagedStudy}
            onClearStudy={() => setStagedStudy(null)}
            disabled={!gatewayStatus.online}
          />
        )}

        {activeTab === 'tracker' && (
          <HmisMilestoneTracker
            initialAccession={trackingAccession}
            initialMrn={trackingMrn}
            onSessionCollision={(msg) => setCollisionMessage(msg)}
            disabled={!gatewayStatus.online}
          />
        )}

        {activeTab === 'gateway' && (
          <HmisGatewayMonitor
            status={gatewayStatus}
            onRefreshStatus={checkStatus}
            onLaunchGateway={handleLaunchGateway}
            launching={launching}
          />
        )}
      </div>
    </div>
  );
}
