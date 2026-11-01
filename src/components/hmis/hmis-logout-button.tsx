'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, Loader2, CheckCircle2, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHmisStatus } from '@/hooks/use-hmis-status';

interface HmisLogoutButtonProps {
  variant?: 'header' | 'sidebar' | 'icon';
  className?: string;
  onLoggedOut?: () => void;
}

export function HmisLogoutButton({
  variant = 'header',
  className,
  onLoggedOut,
}: HmisLogoutButtonProps) {
  const router = useRouter();
  const { online, activeSessions, hasActiveSession, refresh, releaseSession } = useHmisStatus();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const handleLogout = async (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    setStatus('idle');

    try {
      const ok = await releaseSession();
      if (ok) {
        setStatus('success');
        if (onLoggedOut) onLoggedOut();
        setTimeout(() => setStatus('idle'), 3000);
      } else {
        setStatus('error');
        setTimeout(() => setStatus('idle'), 3000);
      }
    } catch {
      setStatus('error');
      setTimeout(() => setStatus('idle'), 3000);
    } finally {
      setLoading(false);
      refresh();
    }
  };

  // 1. ICON VARIANT (Collapsed Sidebar)
  if (variant === 'icon') {
    if (!online) {
      return (
        <div className="relative group">
          <button
            type="button"
            onClick={() => router.push('/hmis')}
            aria-label="HMIS Gateway Offline"
            title="HMIS Gateway is offline. Click to open HMIS Bridge."
            className={cn(
              'w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer border border-outline-variant/60 bg-surface-container-low/60 text-secondary hover:text-on-surface hover:bg-surface-container',
              className
            )}
          >
            <WifiOff className="w-4 h-4 text-secondary/70" />
          </button>
          <div className="absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-surface-container-high border border-outline-variant/80 text-on-surface text-xs font-medium whitespace-nowrap shadow-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50">
            HMIS Gateway Offline
          </div>
        </div>
      );
    }

    if (!hasActiveSession) {
      return (
        <div className="relative group">
          <button
            type="button"
            onClick={() => router.push('/hmis')}
            aria-label="HMIS Gateway Ready"
            title="HMIS Gateway Online (Standby · No active session lock held)"
            className={cn(
              'w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20',
              className
            )}
          >
            <div className="relative flex items-center justify-center">
              <Wifi className="w-4 h-4 text-emerald-400" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-surface-container-low" />
            </div>
          </button>
          <div className="absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-surface-container-high border border-outline-variant/80 text-on-surface text-xs font-medium whitespace-nowrap shadow-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50">
            HMIS Gateway Ready (Standby)
          </div>
        </div>
      );
    }

    // Active session icon button
    return (
      <div className="relative group">
        <button
          type="button"
          onClick={handleLogout}
          disabled={loading}
          aria-label="Release HMIS Portal Session"
          title={`Active HMIS Session locked (${activeSessions}). Click to release so other devices can log in.`}
          className={cn(
            'w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer border',
            status === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-400 hover:bg-rose-500/25 hover:text-rose-300 animate-pulse',
            className
          )}
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
          ) : status === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : (
            <LogOut className="w-4 h-4" />
          )}
        </button>
        <div className="absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-surface-container-high border border-outline-variant/80 text-on-surface text-xs font-medium whitespace-nowrap shadow-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50">
          {status === 'success' ? 'HMIS Session Released' : `Release HMIS Session (${activeSessions})`}
        </div>
      </div>
    );
  }

  // 2. SIDEBAR VARIANT
  if (variant === 'sidebar') {
    if (!online) {
      return (
        <button
          type="button"
          onClick={() => router.push('/hmis')}
          title="HMIS Gateway microservice is offline. Click to open HMIS Bridge."
          className={cn(
            'w-full flex items-center justify-between py-1.5 px-2.5 rounded-lg border border-outline-variant/60 bg-surface-container-low/40 text-xs text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer',
            className
          )}
        >
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-slate-500" />
            <span>HMIS Gateway</span>
          </div>
          <span className="text-[10px] text-secondary/70">Offline</span>
        </button>
      );
    }

    if (!hasActiveSession) {
      return (
        <button
          type="button"
          onClick={() => router.push('/hmis')}
          title="HMIS Gateway Online · Standby (No active session locks)"
          className={cn(
            'w-full flex items-center justify-between py-1.5 px-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 text-xs text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer',
            className
          )}
        >
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>HMIS Gateway</span>
          </div>
          <span className="text-[10px] text-emerald-400/80 font-mono">Ready</span>
        </button>
      );
    }

    // Active session in sidebar
    return (
      <button
        type="button"
        onClick={handleLogout}
        disabled={loading}
        title="Active HMIS Portal session locked. Click to release so other devices can log in."
        className={cn(
          'w-full flex items-center justify-center gap-2 py-1.5 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer',
          status === 'success'
            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            : 'bg-rose-500/15 border-rose-500/30 text-rose-400 hover:bg-rose-500/25 hover:text-rose-300',
          className
        )}
      >
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : status === 'success' ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <LogOut className="w-3.5 h-3.5" />
        )}
        <span>{status === 'success' ? 'HMIS Session Freed' : `Release HMIS Session (${activeSessions})`}</span>
      </button>
    );
  }

  // 3. HEADER VARIANT
  if (!online) {
    return null;
  }

  if (!hasActiveSession) {
    return (
      <button
        type="button"
        onClick={() => router.push('/hmis')}
        title="HMIS Gateway Online · Standby (No active session lock held)"
        className={cn(
          'h-8 px-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer',
          className
        )}
      >
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
        <span className="hidden sm:inline">HMIS Ready</span>
      </button>
    );
  }

  // Header active session logout button
  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loading}
      title="Active HMIS Portal session locked. Click to release and log out so other devices can access."
      className={cn(
        'h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer',
        status === 'success'
          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
          : 'bg-rose-500/15 border-rose-500/40 text-rose-400 hover:bg-rose-500/25 hover:text-rose-300 shadow-xs animate-pulse',
        className
      )}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : status === 'success' ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
      ) : (
        <LogOut className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">
        {status === 'success' ? 'HMIS Freed' : `Release HMIS (${activeSessions})`}
      </span>
    </button>
  );
}
