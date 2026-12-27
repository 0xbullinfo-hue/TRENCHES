import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE_NAME, verifySessionTokenAsync } from '@/server/auth';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { StakeClientView } from '@/components/stake/StakeClientView';
import { StakeRouteGuard } from '@/components/stake/StakeRouteGuard';
import { getStakeStatusForWallet } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function StakePage() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!sessionToken) {
    redirect('/dashboard?tab=STAKE');
  }

  const verified = await verifySessionTokenAsync(sessionToken);
  if (!verified?.wallet) {
    redirect('/dashboard?tab=STAKE');
  }

  const initialData = await getStakeStatusForWallet(verified.wallet);
  return (
    <ErrorBoundary panelName="Stake Management">
      <StakeRouteGuard expectedWallet={verified.wallet}>
        <StakeClientView initialData={initialData} />
      </StakeRouteGuard>
    </ErrorBoundary>
  );
}
