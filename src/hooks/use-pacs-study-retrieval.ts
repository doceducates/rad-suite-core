'use client';

import { useState, useEffect } from 'react';
import { notify } from '@/services/notification.service';

export interface PacsRetrievalState {
  status: 'idle' | 'retrieving' | 'success' | 'offline';
  message?: string;
}

export function usePacsStudyRetrieval(accessionNumber?: string, isLocalCase = false) {
  const [pacsRetrieval, setPacsRetrieval] = useState<PacsRetrievalState>({ status: 'idle' });
  const [showPacsNotice, setShowPacsNotice] = useState(false);

  useEffect(() => {
    if (isLocalCase || !accessionNumber) return;

    let isMounted = true;
    const fetchPacs = async () => {
      setPacsRetrieval({ status: 'retrieving' });
      try {
        const res = await fetch('/api/pacs/retrieve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessionNumber }),
        });
        const data = await res.json();
        if (!isMounted) return;
        if (data.reachable && data.success) {
          setPacsRetrieval({ status: 'success', message: data.message });
          notify.success(data.message || 'DICOM study retrieved from PACS');
        } else {
          setPacsRetrieval({
            status: 'offline',
            message: 'No DICOM images found for this study.',
          });
          notify.info('No DICOM images found for this study. Reporting mode active.', {
            id: `pacs-notice-${accessionNumber}`,
          });
        }
      } catch {
        if (!isMounted) return;
        setPacsRetrieval({
          status: 'offline',
          message: 'No DICOM images available for this study.',
        });
        notify.info('No DICOM images found for this study. Reporting mode active.', {
          id: `pacs-notice-${accessionNumber}`,
        });
      }
    };

    fetchPacs();
    return () => {
      isMounted = false;
    };
  }, [isLocalCase, accessionNumber]);

  return {
    pacsRetrieval,
    showPacsNotice,
    setShowPacsNotice,
  };
}
