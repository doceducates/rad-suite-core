'use client';

import React, { useState } from 'react';
import { Network, RotateCcw, ShieldCheck, Cpu, Save, Check, Wifi } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import type { StallWatchdogConfig, PeerCooperationConfig } from '@/services/clinic-node.types';

interface ClinicClusterWatchdogCardProps {
  initialPeerCooperation?: PeerCooperationConfig | null;
  initialStallWatchdog?: StallWatchdogConfig | null;
  onSavePeerCooperation?: (config: PeerCooperationConfig) => Promise<void>;
  onSaveStallWatchdog?: (config: StallWatchdogConfig) => Promise<void>;
  onChange?: (peer: PeerCooperationConfig, watchdog: StallWatchdogConfig) => void;
  hideSaveButton?: boolean;
  loading?: boolean;
}

export function ClinicClusterWatchdogCard({
  initialPeerCooperation,
  initialStallWatchdog,
  onSavePeerCooperation,
  onSaveStallWatchdog,
  onChange,
  hideSaveButton = false,
  loading = false,
}: ClinicClusterWatchdogCardProps) {
  const [peerEnabled, setPeerEnabled] = useState(initialPeerCooperation?.enabled ?? true);
  const [leaseTtlMinutes, setLeaseTtlMinutes] = useState(initialPeerCooperation?.leaseTtlMinutes ?? 5);

  const [watchdogEnabled, setWatchdogEnabled] = useState(initialStallWatchdog?.enabled ?? true);
  const [softRestartMinutes, setSoftRestartMinutes] = useState(initialStallWatchdog?.softRestartMinutes ?? 20);
  const [autoRebootMinutes, setAutoRebootMinutes] = useState(initialStallWatchdog?.autoRebootMinutes ?? 40);
  const [maxRebootsPerDay, setMaxRebootsPerDay] = useState(initialStallWatchdog?.maxRebootsPerDay ?? 2);

  const [networkWatchdogEnabled, setNetworkWatchdogEnabled] = useState(initialStallWatchdog?.networkWatchdogEnabled ?? true);
  const [wifiGraceMinutes, setWifiGraceMinutes] = useState(initialStallWatchdog?.wifiGraceMinutes ?? 45);
  const [wifiCooldownMinutes, setWifiCooldownMinutes] = useState(initialStallWatchdog?.wifiCooldownMinutes ?? 60);
  const [offlineRebootMinutes, setOfflineRebootMinutes] = useState(initialStallWatchdog?.offlineRebootMinutes ?? 180);

  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const notify = (
    pEn = peerEnabled, lTtl = leaseTtlMinutes,
    wEn = watchdogEnabled, sRestart = softRestartMinutes, aReboot = autoRebootMinutes, mReboots = maxRebootsPerDay,
    nWd = networkWatchdogEnabled, wGrace = wifiGraceMinutes, wCool = wifiCooldownMinutes, oReboot = offlineRebootMinutes
  ) => {
    onChange?.(
      { enabled: pEn, leaseTtlMinutes: lTtl },
      {
        enabled: wEn, softRestartMinutes: sRestart, autoRebootMinutes: aReboot, maxRebootsPerDay: mReboots,
        requireNetworkProbe: true, networkWatchdogEnabled: nWd, wifiGraceMinutes: wGrace,
        wifiCooldownMinutes: wCool, offlineRebootMinutes: oReboot,
      }
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedSuccess(false);
    try {
      if (onSavePeerCooperation) await onSavePeerCooperation({ enabled: peerEnabled, leaseTtlMinutes });
      if (onSaveStallWatchdog) {
        await onSaveStallWatchdog({
          enabled: watchdogEnabled, softRestartMinutes, autoRebootMinutes, maxRebootsPerDay,
          requireNetworkProbe: true, networkWatchdogEnabled, wifiGraceMinutes,
          wifiCooldownMinutes, offlineRebootMinutes,
        });
      }
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-border/70 bg-card shadow-xs">
      <CardHeader className="bg-muted/20 border-b border-border/50 py-3.5 px-4 flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Network className="w-4 h-4" />
          </div>
          <div>
            <CardTitle className="text-sm font-bold text-foreground">Cluster Load Sharing &amp; Stall Self-Healing</CardTitle>
            <CardDescription className="text-xs text-muted-foreground">Cooperative multi-PC deduplication and autonomous watchdog auto-recovery</CardDescription>
          </div>
        </div>
        {!hideSaveButton && (
          <Button size="sm" onClick={handleSave} disabled={saving || loading} className="gap-1.5 text-xs bg-primary text-primary-foreground hover:bg-primary/90 h-8 cursor-pointer">
            {savedSuccess ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving...' : savedSuccess ? 'Saved' : 'Save Policies'}</span>
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-4 space-y-4 text-xs">
        {/* Section 1: Peer Node Load Sharing */}
        <div className="space-y-2.5 p-3.5 rounded-xl border border-border/60 bg-muted/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-primary" />
              <span className="font-bold text-foreground">LAN Peer Cooperative Load Sharing</span>
              <Badge variant="outline" className={peerEnabled ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'text-muted-foreground'}>
                {peerEnabled ? 'Active' : 'Disabled'}
              </Badge>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" checked={peerEnabled} onChange={(e) => { setPeerEnabled(e.target.checked); notify(e.target.checked); }} className="sr-only peer" />
              <div className="w-9 h-5 bg-muted rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary" />
            </label>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            When multiple PCs run the clinic agent on the same network, each PC claims in-flight studies in the central lease registry to prevent duplicate uploads.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Study Lease TTL (Minutes)</label>
              <input
                type="number" min={1} max={30} value={leaseTtlMinutes}
                onChange={(e) => { const v = Math.max(1, parseInt(e.target.value) || 5); setLeaseTtlMinutes(v); notify(peerEnabled, v); }}
                disabled={!peerEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-primary disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Expires dead leases if a peer disconnects</span>
            </div>
          </div>
        </div>

        {/* Section 2: Upload Pipeline Stall Watchdog */}
        <div className="space-y-2.5 p-3.5 rounded-xl border border-border/60 bg-muted/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-amber-500" />
              <span className="font-bold text-foreground">Pipeline Stall Watchdog &amp; Auto-Reboot</span>
              <Badge variant="outline" className={watchdogEnabled ? 'bg-amber-500/10 text-amber-500 border-amber-500/30' : 'text-muted-foreground'}>
                {watchdogEnabled ? 'Guarded' : 'Off'}
              </Badge>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" checked={watchdogEnabled} onChange={(e) => { setWatchdogEnabled(e.target.checked); notify(peerEnabled, leaseTtlMinutes, e.target.checked); }} className="sr-only peer" />
              <div className="w-9 h-5 bg-muted rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary" />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Soft Restart Threshold</label>
              <input
                type="number" min={5} max={60} value={softRestartMinutes}
                onChange={(e) => { const v = Math.max(5, parseInt(e.target.value) || 20); setSoftRestartMinutes(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, v); }}
                disabled={!watchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-primary disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Restarts Orthanc &amp; Edge Agent</span>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Full PC Auto-Reboot</label>
              <input
                type="number" min={15} max={120} value={autoRebootMinutes}
                onChange={(e) => { const v = Math.max(15, parseInt(e.target.value) || 40); setAutoRebootMinutes(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, v); }}
                disabled={!watchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-primary disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Reboots stalled Windows OS</span>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Max Daily Reboots</label>
              <input
                type="number" min={1} max={5} value={maxRebootsPerDay}
                onChange={(e) => { const v = Math.max(1, parseInt(e.target.value) || 2); setMaxRebootsPerDay(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, autoRebootMinutes, v); }}
                disabled={!watchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-primary disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Rate limit per 24 hours</span>
            </div>
          </div>
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-background border border-border/70 text-[11px] text-muted-foreground">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>Anti boot-loop: Auto-reboot strictly blocked if OS booted &lt; 30m or if daily reboot limit reached.</span>
          </div>
        </div>

        {/* Section 3: Wi-Fi Self-Healing Watchdog */}
        <div className="space-y-2.5 p-3.5 rounded-xl border border-border/60 bg-muted/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wifi className="w-4 h-4 text-sky-500" />
              <span className="font-bold text-foreground">Stepwise Wi-Fi &amp; Network Watchdog</span>
              <Badge variant="outline" className={networkWatchdogEnabled ? 'bg-sky-500/10 text-sky-500 border-sky-500/30' : 'text-muted-foreground'}>
                {networkWatchdogEnabled ? 'Guarded' : 'Off'}
              </Badge>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" checked={networkWatchdogEnabled} onChange={(e) => { setNetworkWatchdogEnabled(e.target.checked); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, autoRebootMinutes, maxRebootsPerDay, e.target.checked); }} className="sr-only peer" />
              <div className="w-9 h-5 bg-muted rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-500" />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Disconnect Grace Period</label>
              <input
                type="number" min={15} max={120} value={wifiGraceMinutes}
                onChange={(e) => { const v = Math.max(15, parseInt(e.target.value) || 45); setWifiGraceMinutes(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, autoRebootMinutes, maxRebootsPerDay, networkWatchdogEnabled, v); }}
                disabled={!networkWatchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-sky-500 disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Waits before attempting repair</span>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Remediation Cooldown</label>
              <input
                type="number" min={30} max={180} value={wifiCooldownMinutes}
                onChange={(e) => { const v = Math.max(30, parseInt(e.target.value) || 60); setWifiCooldownMinutes(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, autoRebootMinutes, maxRebootsPerDay, networkWatchdogEnabled, wifiGraceMinutes, v); }}
                disabled={!networkWatchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-sky-500 disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Gap between Wi-Fi heal passes</span>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-foreground block">Offline Hardware Reboot</label>
              <input
                type="number" min={60} max={360} value={offlineRebootMinutes}
                onChange={(e) => { const v = Math.max(60, parseInt(e.target.value) || 180); setOfflineRebootMinutes(v); notify(peerEnabled, leaseTtlMinutes, watchdogEnabled, softRestartMinutes, autoRebootMinutes, maxRebootsPerDay, networkWatchdogEnabled, wifiGraceMinutes, wifiCooldownMinutes, v); }}
                disabled={!networkWatchdogEnabled}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:ring-1 focus:ring-sky-500 disabled:opacity-50"
              />
              <span className="text-[10px] text-muted-foreground">Reboots after 3h deadlocked WAN</span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-background border border-border/70 text-[11px] text-muted-foreground space-y-0.5">
            <span className="font-semibold text-foreground">Stepwise Escalation:</span> 0–45m passive observation &rarr; &ge;45m adapter/service reset &rarr; &ge;3h full reboot.
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
