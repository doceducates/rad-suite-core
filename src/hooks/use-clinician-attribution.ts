'use client';

import { useState, useEffect, useCallback } from 'react';

export const STORAGE_KEY_CONSULTANT = 'radsuite_consultant_name';
export const STORAGE_KEY_PGR = 'radsuite_pgr_name';
const SYNC_EVENT_NAME = 'radsuite:attribution-updated';

interface UserContext {
  name?: string;
  title?: string;
  hmisReportingDoctorName?: string;
  supervisingConsultantName?: string;
}

export function useClinicianAttribution(currentUser?: UserContext) {
  const [consultantName, setConsultantNameState] = useState<string>('');
  const [pgrName, setPgrNameState] = useState<string>('');

  // Hydrate on mount from user context or localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Consultant Attribution
    const rawStoredConsultant = localStorage.getItem(STORAGE_KEY_CONSULTANT) || '';
    // Purge legacy hardcoded mock 'Sumaira' if stored in user's browser
    if (rawStoredConsultant.toLowerCase().includes('sumaira') && !currentUser?.supervisingConsultantName?.toLowerCase().includes('sumaira')) {
      localStorage.removeItem(STORAGE_KEY_CONSULTANT);
    }
    const cleanStoredConsultant = (localStorage.getItem(STORAGE_KEY_CONSULTANT) || '').trim();
    // Prioritize user profile setting from DB over localStorage
    const resolvedConsultant = currentUser?.supervisingConsultantName || cleanStoredConsultant || '';
    setConsultantNameState(resolvedConsultant);

    // 2. Reporting Resident / PGR Attribution
    const rawStoredPgr = (localStorage.getItem(STORAGE_KEY_PGR) || '').trim();
    // Purge stale '(Consultant)' or generic 'Resident Radiologist' from browser
    if (
      (rawStoredPgr.includes('(Consultant)') &&
      currentUser?.hmisReportingDoctorName &&
      !currentUser.hmisReportingDoctorName.includes('(Consultant)')) ||
      rawStoredPgr === 'Resident Radiologist' ||
      rawStoredPgr.includes('Resident Radiologist')
    ) {
      localStorage.removeItem(STORAGE_KEY_PGR);
    }

    const defaultFromUser = currentUser?.hmisReportingDoctorName || (currentUser?.name ? `${currentUser.name} (PGR)` : '');

    // HMIS Profile settings signature is the definitive source of truth
    const resolvedPgr = currentUser?.hmisReportingDoctorName || (localStorage.getItem(STORAGE_KEY_PGR) || '').trim() || defaultFromUser || '';
    setPgrNameState(resolvedPgr);
  }, [currentUser?.name, currentUser?.title, currentUser?.hmisReportingDoctorName, currentUser?.supervisingConsultantName]);

  // Synchronize across components and tabs
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleSync = (e: Event) => {
      const customEvent = e as CustomEvent<{ consultantName?: string; pgrName?: string }>;
      if (customEvent.detail) {
        if (customEvent.detail.consultantName !== undefined) {
          setConsultantNameState(customEvent.detail.consultantName);
        }
        if (customEvent.detail.pgrName !== undefined) {
          setPgrNameState(customEvent.detail.pgrName);
        }
      }
    };

    window.addEventListener(SYNC_EVENT_NAME, handleSync);
    return () => window.removeEventListener(SYNC_EVENT_NAME, handleSync);
  }, []);

  const setConsultantName = useCallback((name: string) => {
    setConsultantNameState(name);
    if (typeof window !== 'undefined') {
      const trimmed = name.trim();
      if (trimmed) {
        localStorage.setItem(STORAGE_KEY_CONSULTANT, trimmed);
      } else {
        localStorage.removeItem(STORAGE_KEY_CONSULTANT);
      }
      window.dispatchEvent(
        new CustomEvent(SYNC_EVENT_NAME, { detail: { consultantName: name } })
      );
      // Persist in background to user profile
      fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supervisingConsultantName: trimmed }),
      }).catch(() => {});
    }
  }, []);

  const setPgrName = useCallback((name: string) => {
    setPgrNameState(name);
    if (typeof window !== 'undefined') {
      const trimmed = name.trim();
      if (trimmed) {
        localStorage.setItem(STORAGE_KEY_PGR, trimmed);
      } else {
        localStorage.removeItem(STORAGE_KEY_PGR);
      }
      window.dispatchEvent(
        new CustomEvent(SYNC_EVENT_NAME, { detail: { pgrName: name } })
      );
    }
  }, []);

  return {
    consultantName,
    setConsultantName,
    pgrName,
    setPgrName,
  };
}
