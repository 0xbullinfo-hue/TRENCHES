import React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HeroTerminal } from '@/components/HeroTerminal';
import { ValuePropositionSection } from '@/components/landing/ValuePropositionSection';
import { AlphaIntelligencePreview } from '@/components/landing/AlphaIntelligencePreview';
import { PerformanceTrustSection } from '@/components/landing/PerformanceTrustSection';
import { PipelineGrid } from '@/components/PipelineGrid';
import { HowItWorksSection } from '@/components/landing/HowItWorksSection';
import { TierSection } from '@/components/landing/TierSection';
import { MethodologyAndRiskSection } from '@/components/landing/MethodologyAndRiskSection';
import { CommunitySection } from '@/components/landing/CommunitySection';
import { getHomepagePipelineEntries } from '@/server/ledger';

export const revalidate = 60;

export default async function LandingPage() {
  const resolvedEntries = await getHomepagePipelineEntries(4);

  return (
    <div className="flex flex-col bg-canvas text-text-primary">
      {/* 1. Hero Section & Sanitized Product Experience */}
      <HeroTerminal />

      {/* 2. Concise Platform & Value Proposition */}
      <ValuePropositionSection />

      {/* 3. Product Preview (Sanitized Alpha Call Anatomy) */}
      <AlphaIntelligencePreview />

      {/* 4. Public Ledger Preview (Authoritative Stats/Awaiting Publication + 4 Cards) */}
      <ErrorBoundary panelName="Performance & Trust">
        <PerformanceTrustSection showIntegrityPledge={false} compactBottom={true} />
      </ErrorBoundary>
      <PipelineGrid resolvedEntries={resolvedEntries} embeddedInLedgerPreview={true} />

      {/* 5. How TRENCHLABS Works */}
      <HowItWorksSection />

      {/* 6. Membership and Access */}
      <ErrorBoundary panelName="Membership Tiers">
        <TierSection />
      </ErrorBoundary>

      {/* 7. Research Methodology and Risk Information */}
      <MethodologyAndRiskSection />

      {/* 8. Community CTA */}
      <CommunitySection />
    </div>
  );
}
