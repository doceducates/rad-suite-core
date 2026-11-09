import React from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getCurrentUser } from '@/services/auth.service';
import { config } from '@/lib/config';
import { AtlasLandingView } from '@/components/atlas/landing/atlas-landing-view';
import { LandingHeader } from '@/components/landing/landing-header';
import { LandingHero } from '@/components/landing/landing-hero';
import { LandingDicomShowcase } from '@/components/landing/landing-dicom-showcase';
import { LandingFeaturesBento } from '@/components/landing/landing-features-bento';
import { LandingComparison } from '@/components/landing/landing-comparison';
import { LandingAlphaCta } from '@/components/landing/landing-alpha-cta';
import { LandingFooter } from '@/components/landing/landing-footer';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const headerList = await headers();
  const host = (headerList.get('host') || '').toLowerCase();
  const isAtlas = host.includes('atlas') || config.isAtlasMode;

  if (isAtlas) {
    return {
      title: 'DocEducates Atlas — Interactive Human Anatomy Academy',
      description: 'Master clinical cross-sectional anatomy with 14,089 real diagnostic slices, bilingual Terminologia Anatomica, and interactive self-quizzing.',
    };
  }

  return {
    title: 'Rad Suite — Advanced Radiology Reporting Workstation',
    description: 'Hospital-grade radiology reporting, PACS imaging, voice dictation, and HMIS bridge.',
  };
}

export default async function HomePage() {
  const user = await getCurrentUser();
  const headerList = await headers();
  const host = headerList.get('host') || '';
  const isAtlasHost = host.toLowerCase().includes('atlas') || config.isAtlasMode;

  if (isAtlasHost) {
    return <AtlasLandingView user={user} />;
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col selection:bg-primary/20 selection:text-primary">
      <LandingHeader user={user} />
      <main className="flex-1">
        <LandingHero />
        <LandingDicomShowcase />
        <LandingFeaturesBento />
        <LandingComparison />
        <LandingAlphaCta />
      </main>
      <LandingFooter />
    </div>
  );
}
