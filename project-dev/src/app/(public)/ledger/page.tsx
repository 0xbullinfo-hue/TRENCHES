import { redirect } from 'next/navigation';

/**
 * Legacy public Performance Ledger route permanently superseded by `/experiments`.
 * Backend `/api/ledger/**` and Admin `/admin/ledger/**` routes remain preserved.
 */
export default function PublicLedgerRedirectPage() {
  redirect('/experiments');
}
