import { Metadata } from 'next';
import { getModules } from '@/services/anatomy.service';
import { AtlasView } from '@/components/atlas/atlas-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Anatomy Atlas | Rad Suite',
  description: 'Interactive Multi-Planar Cross-Sectional Anatomy Atlas with Diagnostic & Self-Quiz Modes',
};

export default async function AtlasPage() {
  const initialModules = getModules();

  return <AtlasView initialModules={initialModules} />;
}
