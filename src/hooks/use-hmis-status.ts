'use client';

import { useState, useEffect, useCallback } from 'react';

export interface HmisStatusState {
  online: boolean;
  starting: boolean;
  activeSessions: number;
  hasActiveSession: boolean;
  safetyMode?: string;
  loading: boolean;
  error?: string | null;
}

export function useHmisStatus(pollIntervalMs: number = 12000) {
  const [status, setStatus] = useState<HmisStatusState>({
    online: false,
    starting: false,
    activeSessions: 0,
    hasActiveSession: false,
    loading: true,
    error: null,
  });

  const checkStatus = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      const res = await fetch('/api/hmis/status', {
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        setStatus((prev) => ({
          ...prev,
          online: false,
          activeSessions: 0,
          hasActiveSession: false,
          loading: false,
        }));
        return;
      }

      const data = await res.json();
      const activeCount = Number(data.activeSessions) || 0;
      setStatus({
        online: Boolean(data.online),
        starting: Boolean(data.starting),
        activeSessions: activeCount,
        hasActiveSession: activeCount > 0,
        safetyMode: data.safetyMode,
        loading: false,
        error: data.error || null,
      });
    } catch (err: any) {
      setStatus((prev) => ({
        ...prev,
        online: false,
        activeSessions: 0,
        hasActiveSession: false,
        loading: false,
        error: err.message,
      }));
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    checkStatus();

    const handleCustomChange = () => {
      checkStatus();
    };

    window.addEventListener('hmis-status-changed', handleCustomChange);
    const interval = setInterval(checkStatus, pollIntervalMs);

    return () => {
      window.removeEventListener('hmis-status-changed', handleCustomChange);
      clearInterval(interval);
    };
  }, [checkStatus, pollIntervalMs]);

  const releaseSession = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/hmis/force-release', { method: 'POST' });
      const data = await res.json();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('hmis-status-changed'));
      }
      await checkStatus();
      return Boolean(res.ok && data.success);
    } catch {
      return false;
    }
  }, [checkStatus]);

  return {
    ...status,
    refresh: checkStatus,
    releaseSession,
  };
}
