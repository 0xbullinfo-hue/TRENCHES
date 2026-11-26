import React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HeroTerminal } from '@/components/HeroTerminal';
import { HowItWorksSection } from '@/components/landing/HowItWorksSection';
import { PipelineGrid } from '@/components/PipelineGrid';
import { AlphaIntelligencePreview } from '@/components/landing/AlphaIntelligencePreview';
import { TierSection } from '@/components/landing/TierSection';
import { PerformanceTrustSection } from '@/components/landing/PerformanceTrustSection';
import { CommunitySection } from '@/components/landing/CommunitySection';
import { getHomepagePipelineEntries } from '@/server/ledger';

export const revalidate = 60;

export default async function LandingPage() {
  const resolvedEntries = await getHomepagePipelineEntries(4);

  return (
    <div className="flex flex-col bg-canvas text-text-primary">
      {/* 1. Hero Section & Trust Metrics */}
      <HeroTerminal />

      {/* 2. How The Lab Works (4-Stage Process) */}
      <HowItWorksSection />

      {/* 3. Incubator Pipeline (Authoritative Resolved Calls or Illustrative Preview) */}
      <PipelineGrid resolvedEntries={resolvedEntries} />

      {/* 4. Alpha Intelligence Preview (Anatomy of a Trade Call) */}
      <AlphaIntelligencePreview />

      {/* 5. Access Tiers & Feature Matrix */}
      <ErrorBoundary panelName="Membership Tiers">
        <TierSection />
      </ErrorBoundary>

      {/* 6. Performance & Trust (Verified Ledger Statistics & Disclosures) */}
      <ErrorBoundary panelName="Performance & Trust">
        <PerformanceTrustSection />
      </ErrorBoundary>

      {/* 7. Community Conversion (Build with the Lab) */}
      <CommunitySection />
    </div>
  );
}
