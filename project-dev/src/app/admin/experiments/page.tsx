import React from 'react';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { verifySessionTokenAsync, SESSION_COOKIE_NAME } from '@/server/auth';
import { isAdminWallet } from '@/lib/config';
import { getAdminExperimentsOverview } from '@/server/experiments-admin';
import { AdminExperimentsWorkspace } from '@/components/admin/AdminExperimentsWorkspace';

export const dynamic = 'force-dynamic';

export default async function AdminExperimentsPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    notFound();
  }

  const verified = await verifySessionTokenAsync(token);
  if (!verified || !isAdminWallet(verified.wallet)) {
    notFound();
  }

  const overview = await getAdminExperimentsOverview();

  return (
    <AdminExperimentsWorkspace
      initialExperiments={overview.experiments}
      availableCalls={overview.availableCalls}
      registryAvailable={overview.registryAvailable}
      storeAvailable={overview.storeAvailable}
      storeError={overview.storeError}
    />
  );
}
