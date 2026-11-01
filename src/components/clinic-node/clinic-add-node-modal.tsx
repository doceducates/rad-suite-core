'use client';

import React, { useState } from 'react';
import { HardDrive, Download, Plus, Check, Copy } from 'lucide-react';
import { Modal, ModalHeader, ModalTitle, ModalDescription, ModalBody, ModalFooter } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { notify } from '@/services/notification.service';

interface ClinicAddNodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNodeRegistered: (nodeId: string) => void;
}

export function ClinicAddNodeModal({ isOpen, onClose, onNodeRegistered }: ClinicAddNodeModalProps) {
  const [nodeId, setNodeId] = useState('');
  const [nodeName, setNodeName] = useState('');
  const [hostname, setHostname] = useState('');
  const [modality, setModality] = useState('MR');
  const [pacsHost, setPacsHost] = useState('127.0.0.1');
  const [pacsPort, setPacsPort] = useState('8040');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const cleanNodeId = nodeId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  const configPreview = {
    nodeId: cleanNodeId || 'clinic-new-node',
    name: nodeName.trim() || cleanNodeId || 'Clinic Console',
    primaryHostname: 'CLINIC-WORKSTATION-01',
    radSuiteUrl: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3780',
    clinicNodeToken: 'node-token-key',
    orthancHttpPort: 18042,
    pacs: { host: pacsHost, port: parseInt(pacsPort, 10) || 8040 },
    s3: {
      endpoint: 'https://s3.your-domain.com',
      region: 'us-east-1',
      bucket: 'rad-suite',
    },
    syncRules: {
      allowedModalities: modality === 'ALL' ? [] : [modality],
      descriptionKeywords: modality === 'MR' ? ['brain', 'spine', 'lumbar', 'cervical'] : [],
      syncMode: 'auto_filtered',
    },
  };

  const handleRegister = async () => {
    if (!cleanNodeId) {
      notify.error('Please enter a valid Node ID (e.g. node-desktop-5l3rn6b)');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/clinic-node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: cleanNodeId,
          action: 'register-node',
          payload: {
            name: nodeName.trim() || cleanNodeId,
            hostname: hostname.trim(),
            pacsStatus: { connected: false, targetHost: pacsHost, targetPort: parseInt(pacsPort, 10) },
            syncRules: configPreview.syncRules,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        notify.success(`Node '${cleanNodeId}' registered successfully.`);
        onNodeRegistered(cleanNodeId);
        onClose();
        setNodeId('');
        setNodeName('');
        setHostname('');
      } else {
        throw new Error(data.error || 'Failed to register node');
      }
    } catch (e: any) {
      notify.error(e.message || 'Could not register node');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyConfig = () => {
    navigator.clipboard.writeText(JSON.stringify(configPreview, null, 2));
    setCopied(true);
    notify.info('agent-config.json copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadBundleUrl = `/api/clinic-node/bundle?nodeId=${encodeURIComponent(cleanNodeId || 'new-node')}`;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <ModalHeader onClose={onClose}>
        <div className="w-7 h-7 rounded-lg bg-primary/20 text-primary flex items-center justify-center shrink-0">
          <HardDrive className="w-4 h-4" />
        </div>
        <div>
          <ModalTitle>Deploy & Connect New Clinic Node</ModalTitle>
          <ModalDescription>Register a new hospital DICOM workstation and generate pre-configured installation binaries.</ModalDescription>
        </div>
      </ModalHeader>

      <ModalBody className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">Friendly Display Name</label>
            <Input
              placeholder="e.g. Secondary Clinic Console"
              value={nodeName}
              onChange={(e) => setNodeName(e.target.value)}
              className="text-xs"
            />
            <p className="text-[10px] text-secondary">Custom editable label for this PC.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">Node ID / Identifier *</label>
            <Input
              placeholder="e.g. node-desktop-5l3rn6b"
              value={nodeId}
              onChange={(e) => setNodeId(e.target.value)}
              className="font-mono text-xs"
            />
            <p className="text-[10px] text-secondary">Unique system name. Hyphens & letters only.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">PC Hostname (os.hostname)</label>
            <Input
              placeholder="e.g. DESKTOP-5L3RN6B"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              className="font-mono text-xs"
            />
            <p className="text-[10px] text-secondary">Hardware hostname for auto-identification.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">Target Modality</label>
            <select
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-container border border-outline-variant/60 text-xs text-on-surface focus:outline-none"
            >
              <option value="MR">MRI (Magnetic Resonance)</option>
              <option value="CT">CT (Computed Tomography)</option>
              <option value="CR">CR / Digital X-Ray</option>
              <option value="US">Ultrasound</option>
              <option value="ALL">All Modalities (General Harvester)</option>
            </select>
            <p className="text-[10px] text-secondary">Defines automated sync and harvest filters.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">Hospital PACS IP</label>
            <Input
              value={pacsHost}
              onChange={(e) => setPacsHost(e.target.value)}
              placeholder="127.0.0.1 or pacs.hospital.lan"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-on-surface">Hospital PACS Port</label>
            <Input
              value={pacsPort}
              onChange={(e) => setPacsPort(e.target.value)}
              placeholder="8040"
              className="font-mono text-xs"
            />
          </div>
        </div>

        {/* Config JSON Preview */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-on-surface">Pre-Configured agent-config.json</span>
            <button
              onClick={handleCopyConfig}
              className="flex items-center gap-1 text-[10px] text-primary hover:underline cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="p-2.5 rounded-xl bg-surface-container-high/80 border border-outline-variant/40 font-mono text-[10px] text-on-surface-variant max-h-32 overflow-y-auto">
            {JSON.stringify(configPreview, null, 2)}
          </pre>
        </div>

        <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 text-[11px] text-on-surface flex items-start gap-2.5">
          <Download className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-primary">Pre-Configured Offline Installer Available</p>
            <p className="text-secondary text-[10px]">
              You can download a complete offline ZIP containing <code>Orthanc.exe</code>, <code>nssm.exe</code>, and this pre-populated config ready to run on the destination PC.
            </p>
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <a
          href={downloadBundleUrl}
          download={`clinic-node-${cleanNodeId || 'package'}.zip`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline-variant/60 bg-surface-container text-xs font-medium hover:bg-surface-container-high transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-primary" />
          Download Package (.ZIP)
        </a>
        <Button
          variant="primary"
          size="sm"
          onClick={handleRegister}
          disabled={submitting || !cleanNodeId}
          className="gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          {submitting ? 'Registering...' : 'Register Node in Workstation'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
