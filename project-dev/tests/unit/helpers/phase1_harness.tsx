import React, { act, useEffect } from 'react';
import * as ReactDOMClient from 'react-dom/client';
import { WalletContext as SolanaWalletContext, type WalletContextState } from '@solana/wallet-adapter-react';
import { WalletContext as AppWalletContext, type WalletContextValue } from '../../../src/context/WalletContext';
import { AuthProvider, useAuthState, type AuthContextValue } from '../../../src/context/AuthContext';
import {
  VerificationDismissalProvider,
  useVerificationDismissal,
  type VerificationDismissalContextValue,
} from '../../../src/context/VerificationDismissalContext';
import { GenesisContext, type GenesisContextValue } from '../../../src/context/GenesisContext';
import { DashboardOverview, type DashboardOverviewProps } from '../../../src/components/dashboard/DashboardOverview';
import {
  MembershipRestrictionScreen,
  type MembershipRestrictionScreenProps,
} from '../../../src/components/dashboard/MembershipRestrictionScreen';
import { IncubatorHub } from '../../../src/components/dashboard/IncubatorHub';
import { TIERS } from '../../../src/lib/tiers';
import { GENESIS_MINT } from '../../../src/lib/config';
import { makeMockGenesisContext, makeMockPublicKey, makeMockWalletContext } from './campaign_card_harness';

export { makeMockGenesisContext, makeMockPublicKey, makeMockWalletContext };

export function makeMockAppWalletValue(
  overrides: Partial<WalletContextValue> = {}
): WalletContextValue {
  return {
    connected: false,
    publicKeyBase58: null,
    shortAddress: '',
    ataAddress: null,
    genesisMint: GENESIS_MINT,
    balance: 0,
    formattedBalance: '0',
    tier: TIERS.LOCKED,
    multiplier: 1,
    capSol: 0,
    points: 0,
    isZeroBalance: true,
    isAdmin: false,
    demoPreset: 'live',
    setDemoPreset: () => undefined,
    connectWallet: () => undefined,
    switchWallet: () => undefined,
    disconnectDemoOrWallet: async () => undefined,
    demoEnabled: false,
    boundEvmAddress: '',
    setBoundEvmAddress: () => true,
    serverTier: null,
    setOnChainBalance: () => undefined,
    setServerTier: () => undefined,
    ...overrides,
  };
}

export async function mountDismissalHarness() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  const snapshot: { current: VerificationDismissalContextValue | null } = { current: null };

  function Capture() {
    const ctx = useVerificationDismissal();
    useEffect(() => {
      snapshot.current = ctx;
    }, [ctx]);
    return (
      <div data-testid="dismissal-count">{ctx.dismissedWallets.size}</div>
    );
  }

  await act(async () => {
    root.render(
      <VerificationDismissalProvider>
        <Capture />
      </VerificationDismissalProvider>
    );
  });

  return {
    container,
    get ctx() {
      if (!snapshot.current) throw new Error('Dismissal context not initialized');
      return snapshot.current;
    },
    async rerenderChild() {
      await act(async () => {
        root.render(
          <VerificationDismissalProvider>
            <Capture />
          </VerificationDismissalProvider>
        );
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

export async function mountRealAuthHarness(initial: {
  solanaWallet: WalletContextState;
  appWallet: WalletContextValue;
}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  let currentSolana = initial.solanaWallet;
  let currentApp = initial.appWallet;
  const authRef: { current: AuthContextValue | null } = { current: null };
  const dismissalRef: { current: VerificationDismissalContextValue | null } = { current: null };

  function Consumer() {
    const auth = useAuthState();
    const dismissal = useVerificationDismissal();
    useEffect(() => {
      authRef.current = auth;
      dismissalRef.current = dismissal;
    }, [auth, dismissal]);
    return (
      <div
        data-testid="auth-snapshot"
        data-verified={String(auth.authSession.cryptoVerified)}
        data-tier={auth.authSession.tier}
        data-wallet={auth.authSession.walletAddress ?? ''}
      />
    );
  }

  const renderWith = async () => {
    await act(async () => {
      root.render(
        <SolanaWalletContext.Provider value={currentSolana}>
          <VerificationDismissalProvider>
            <AppWalletContext.Provider value={currentApp}>
              <AuthProvider>
                <Consumer />
              </AuthProvider>
            </AppWalletContext.Provider>
          </VerificationDismissalProvider>
        </SolanaWalletContext.Provider>
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
  };

  await renderWith();

  return {
    container,
    get auth() {
      if (!authRef.current) throw new Error('AuthContext not captured');
      return authRef.current;
    },
    get dismissal() {
      if (!dismissalRef.current) throw new Error('VerificationDismissalContext not captured');
      return dismissalRef.current;
    },
    async update(next: {
      solanaWallet?: WalletContextState;
      appWallet?: WalletContextValue;
    }) {
      if (next.solanaWallet) currentSolana = next.solanaWallet;
      if (next.appWallet) currentApp = next.appWallet;
      await renderWith();
    },
    async flush(ms = 30) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

export async function mountDashboardOverview(
  props: DashboardOverviewProps,
  genesisOverrides: Partial<GenesisContextValue> = {}
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  let currentProps = props;
  const genesis = makeMockGenesisContext({
    connected: props.connected,
    publicKeyBase58: props.walletAddress ?? null,
    needsSignature: Boolean(props.needsVerification),
    verificationState: props.isVerified ? 'VERIFIED' : 'CONNECTED_UNVERIFIED',
    ...genesisOverrides,
  });

  const renderWith = async () => {
    await act(async () => {
      root.render(
        <VerificationDismissalProvider>
          <GenesisContext.Provider value={genesis}>
            <DashboardOverview {...currentProps} />
          </GenesisContext.Provider>
        </VerificationDismissalProvider>
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  await renderWith();

  return {
    container,
    async update(nextProps: Partial<DashboardOverviewProps>) {
      currentProps = { ...currentProps, ...nextProps };
      await renderWith();
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

export async function mountMembershipRestriction(props: MembershipRestrictionScreenProps) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(<MembershipRestrictionScreen {...props} />);
  });

  return {
    container,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

export async function mountIncubatorHub(genesis: GenesisContextValue) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  let currentGenesis = genesis;

  const renderWith = async () => {
    const mockSolanaWallet = makeMockWalletContext({
      connected: currentGenesis.connected,
      publicKey: currentGenesis.publicKeyBase58
        ? makeMockPublicKey(currentGenesis.publicKeyBase58)
        : null,
    });
    await act(async () => {
      root.render(
        <SolanaWalletContext.Provider value={mockSolanaWallet}>
          <VerificationDismissalProvider>
            <GenesisContext.Provider value={currentGenesis}>
              <IncubatorHub />
            </GenesisContext.Provider>
          </VerificationDismissalProvider>
        </SolanaWalletContext.Provider>
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 35));
    });
  };

  await renderWith();

  return {
    container,
    async update(nextGenesis: GenesisContextValue) {
      currentGenesis = nextGenesis;
      await renderWith();
    },
    async flush(ms = 35) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}
