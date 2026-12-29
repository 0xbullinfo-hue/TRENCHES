'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatChainLabel, formatLedgerDate, formatMultiplier, formatTicker, truncateAddress } from '@/lib/ledger/format';
import { Plus, Trash2, Edit, Loader2 } from 'lucide-react';

interface LedgerItem {
  id: string;
  ticker: string;
  chain: string;
  contract_address: string;
  multiplier: string;
  closed_at: string;
  posted_by: string;
  posted_at: string;
  updated_at?: string | null;
  edited: boolean;
}

export function AdminLedgerTable({ initialEntries }: { initialEntries: LedgerItem[] }) {
  const router = useRouter();
  const [entries, setEntries] = useState<LedgerItem[]>(initialEntries);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteModalEntry, setDeleteModalEntry] = useState<LedgerItem | null>(null);
  const [confirmTickerInput, setConfirmTickerInput] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deleteModalEntry) return;

    if (confirmTickerInput.trim().toUpperCase() !== deleteModalEntry.ticker.toUpperCase()) {
      setDeleteError(`Please type ${deleteModalEntry.ticker.toUpperCase()} exactly to confirm`);
      return;
    }

    setDeletingId(deleteModalEntry.id);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/admin/ledger/${deleteModalEntry.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error(`Failed to delete (${res.status})`);
      }
      setEntries((prev) => prev.filter((e) => e.id !== deleteModalEntry.id));
      setDeleteModalEntry(null);
      setConfirmTickerInput('');
      router.refresh();
    } catch (err) {
      setDeleteError((err as Error).message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-default">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-badge bg-mint-900/40 text-mint-300 border border-mint-700 uppercase tracking-[0.05em]">
              Admin Area
            </span>
            <span className="text-2xs font-mono text-text-secondary">{entries.length} Total Records</span>
          </div>
          <h1 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase text-text-primary tracking-tight mt-1">
            Closed Call Ledger Management
          </h1>
          <p className="font-sans text-sm text-text-secondary mt-1">
            Manage official trade records rendered on the public /ledger and dashboard showcase.
          </p>
        </div>

        <Link
          href="/admin/ledger/new"
          className="h-10 px-5 rounded-input bg-transparent hover:bg-mint-900/40 text-mint-400 border border-accent hover:border-mint-500 font-sans font-black text-xs uppercase tracking-wider inline-flex items-center gap-2 self-start sm:self-auto transition-colors tl-focus-ring"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>New Entry</span>
        </Link>
      </div>

      {/* Table Container */}
      <div className="rounded-card bg-surface border border-default overflow-hidden">
        {entries.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <p className="font-sans text-sm text-text-secondary">No ledger entries posted yet.</p>
            <Link
              href="/admin/ledger/new"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-mint-400 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create the first ledger entry</span>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-sans text-sm">
              <thead className="bg-canvas text-2xs uppercase tracking-wider font-bold text-text-secondary border-b border-default">
                <tr>
                  <th className="py-3.5 px-4">Ticker</th>
                  <th className="py-3.5 px-4">Chain</th>
                  <th className="py-3.5 px-4">Multiplier</th>
                  <th className="py-3.5 px-4">Contract (CA)</th>
                  <th className="py-3.5 px-4">Date Closed</th>
                  <th className="py-3.5 px-4">Posted By</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle font-mono text-xs">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-elevated transition-colors">
                    <td className="py-3.5 px-4 font-bold text-text-primary flex items-center gap-2">
                      <span>{formatTicker(entry.ticker)}</span>
                      {entry.edited && (
                        <span className="text-[10px] uppercase font-semibold text-status-warning bg-status-warning/10 border border-status-warning/40 px-2 py-0.5 rounded-badge tracking-[0.05em]">
                          edited
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-text-secondary font-sans capitalize">
                      {formatChainLabel(entry.chain)}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-mint-400 tnum">
                      {formatMultiplier(entry.multiplier)}
                    </td>
                    <td className="py-3.5 px-4 text-text-secondary" title={entry.contract_address}>
                      {truncateAddress(entry.contract_address)}
                    </td>
                    <td className="py-3.5 px-4 text-text-secondary">
                      {formatLedgerDate(entry.closed_at)}
                    </td>
                    <td className="py-3.5 px-4 text-text-tertiary">
                      {truncateAddress(entry.posted_by)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/admin/ledger/${entry.id}/edit`}
                          className="p-1.5 rounded-input bg-elevated hover:border-strong border border-default text-text-secondary hover:text-text-primary transition-colors"
                          title="Edit Entry"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteModalEntry(entry);
                            setConfirmTickerInput('');
                            setDeleteError(null);
                          }}
                          className="p-1.5 rounded-input bg-elevated hover:bg-status-error/10 border border-default text-text-secondary hover:text-status-error transition-colors cursor-pointer"
                          title="Delete Entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal (§1 Acceptance Criteria #7) */}
      {deleteModalEntry && (
        <div className="fixed inset-0 z-50 bg-canvas/80 flex items-center justify-center p-4">
          <div className="bg-surface border border-default rounded-card max-w-md w-full p-6 space-y-4">
            <h3 className="font-sans text-lg font-black uppercase text-text-primary tracking-tight">
              Delete Ledger Entry for ${deleteModalEntry.ticker}?
            </h3>
            <p className="font-sans text-xs text-text-secondary leading-relaxed">
              This is a permanent hard delete. To prevent accidental removals, please type{' '}
              <strong className="text-text-primary font-mono">{deleteModalEntry.ticker}</strong> below to confirm.
            </p>

            <input
              type="text"
              value={confirmTickerInput}
              onChange={(e) => setConfirmTickerInput(e.target.value)}
              placeholder={`Type "${deleteModalEntry.ticker}"`}
              className="w-full h-11 px-3 rounded-input bg-input border border-default text-text-primary font-mono text-sm focus:border-status-error tl-focus-ring"
            />

            {deleteError && (
              <p className="font-mono text-xs text-status-error">{deleteError}</p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModalEntry(null)}
                className="h-10 px-4 rounded-input border border-default hover:bg-elevated text-text-secondary hover:text-text-primary font-sans text-xs font-bold uppercase transition-colors cursor-pointer tl-focus-ring"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deletingId !== null}
                className="h-10 px-5 rounded-input bg-transparent hover:bg-status-error/10 active:bg-status-error/20 border border-status-error/30 text-status-error font-sans text-xs font-black uppercase transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 tl-focus-ring"
              >
                {deletingId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

