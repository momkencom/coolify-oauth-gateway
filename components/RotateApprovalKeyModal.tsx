'use client';

import React, { useState } from 'react';
import { X, KeyRound, Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';

interface RotateApprovalKeyModalProps {
  isOpen: boolean;
  adminToken: string;
  onClose: () => void;
  onRotated?: () => void;
}

export default function RotateApprovalKeyModal({
  isOpen,
  adminToken,
  onClose,
  onRotated,
}: RotateApprovalKeyModalProps) {
  const [currentKey, setCurrentKey] = useState('');
  const [newKey, setNewKey] = useState('');
  const [confirmNewKey, setConfirmNewKey] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setCurrentKey('');
    setNewKey('');
    setConfirmNewKey('');
    setShowKeys(false);
    setError(null);
    setSuccess(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (!/^\d{8}$/.test(currentKey)) {
      setError('Enter your current 8-digit approval access key.');
      return;
    }
    if (!/^\d{8}$/.test(newKey)) {
      setError('New approval access key must be exactly 8 numeric digits.');
      return;
    }
    if (newKey !== confirmNewKey) {
      setError('New approval access key and confirmation do not match.');
      return;
    }
    if (newKey === currentKey) {
      setError('New approval access key must differ from the current key.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/rotate-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          currentKey,
          newKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || 'Unable to rotate approval access key.');
        return;
      }

      setSuccess(true);
      setCurrentKey('');
      setNewKey('');
      setConfirmNewKey('');
      onRotated?.();
    } catch {
      setError('Network error while rotating approval access key.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rotate-key-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 id="rotate-key-title" className="text-base font-semibold text-slate-900">
                Rotate Approval Access Key
              </h2>
              <p className="text-xs text-slate-500">
                Update the 8-digit key used for console unlock and OAuth2 consent.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close key rotation modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Approval access key rotated successfully. Existing admin session stays active until locked.
              </span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowKeys((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {showKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showKeys ? 'Hide digits' : 'Show digits'}
            </button>
          </div>

          <div>
            <label htmlFor="rotate-current-key" className="block text-xs font-medium text-slate-700 mb-1">
              Current 8-Digit Key
            </label>
            <input
              id="rotate-current-key"
              type={showKeys ? 'text' : 'password'}
              inputMode="numeric"
              maxLength={8}
              placeholder="12345678"
              value={currentKey}
              onChange={(e) => setCurrentKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label htmlFor="rotate-new-key" className="block text-xs font-medium text-slate-700 mb-1">
              New 8-Digit Key
            </label>
            <input
              id="rotate-new-key"
              type={showKeys ? 'text' : 'password'}
              inputMode="numeric"
              maxLength={8}
              placeholder="87654321"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label htmlFor="rotate-confirm-key" className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New 8-Digit Key
            </label>
            <input
              id="rotate-confirm-key"
              type={showKeys ? 'text' : 'password'}
              inputMode="numeric"
              maxLength={8}
              placeholder="87654321"
              value={confirmNewKey}
              onChange={(e) => setConfirmNewKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={resetAndClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {success ? 'Done' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Rotating Key...' : 'Update Access Key'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
