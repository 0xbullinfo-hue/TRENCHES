import React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HeroTerminal } from '@/components/HeroTerminal';
import { UnifiedIntroCard } from '@/components/landing/UnifiedIntroCard';
import { ValuePropositionSection } from '@/components/landing/ValuePropositionSection';
import { HowItWorksSection } from '@/components/landing/HowItWorksSection';
import { PipelineGrid } from '@/components/PipelineGrid';
import { PerformanceTrustSection } from '@/components/landing/PerformanceTrustSection';
import { AlphaIntelligencePreview } from '@/components/landing/AlphaIntelligencePreview';
import { TierSection } from '@/components/landing/TierSection';
import { MethodologyAndRiskSection } from '@/components/landing/MethodologyAndRiskSection';
import { CommunitySection } from '@/components/landing/CommunitySection';
import { getHomepagePipelineEntries } from '@/server/ledger';

export const revalidate = 60;

export default async function LandingPage() {
  const resolvedEntries = await getHomepagePipelineEntries(4);

  return (
    <div className="flex flex-col bg-canvas text-text-primary">
      {/* 1. Restored Bold Hero Image & Headline */}
      <HeroTerminal />

      {/* 2. Unified TRENCHLABS HQ / CURATED INCUBATOR / PRODUCT PREVIEW / JOIN THE COMMUNITY Card */}
      <UnifiedIntroCard />

      {/* 3. CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES */}
      <ValuePropositionSection />

      {/* 4. Curated Alpha Research Process */}
      <HowItWorksSection />

      {/* 5. RESOLVED RESEARCH CALLS (or Truthful Unverified Preview for $LITY, $BC400, $WATER, $AZUKI) */}
      <PipelineGrid resolvedEntries={resolvedEntries} />

      {/* 6. Public Ledger Summary & Reconciliation Status */}
      <ErrorBoundary panelName="Performance & Trust">
        <PerformanceTrustSection showIntegrityPledge={false} />
      </ErrorBoundary>

      {/* 7. How Members Review Alpha & Evaluate Guided Entry */}
      <AlphaIntelligencePreview />

      {/* 8. GENESIS ($H42) Access Explanation & Membership Tiers */}
      <ErrorBoundary panelName="Membership Tiers">
        <TierSection />
      </ErrorBoundary>

      {/* 9. Research Methodology and Risk Disclosure */}
      <MethodologyAndRiskSection />

      {/* 10. Final JOIN THE COMMUNITY CTA */}
      <CommunitySection />
    </div>
  );
}
