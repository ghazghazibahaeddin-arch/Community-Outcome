import type { Metadata } from 'next';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicDiscoveryCatalog } from '@/lib/services/growthEngineService';
import { DiscoverPublicClient } from './DiscoverPublicClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Discover Open Rooms, Projects & Challenges | Community Outcome',
  description:
    'Browse public Open Rooms, Open Projects, Challenge Relays, Skill Exchange offers, Feedback Requests, Idea Garden entries, and Skill Proofs — free with no login required to explore.',
  openGraph: {
    title: 'Discover | Community Outcome',
    description: 'Explore Open Rooms, Projects, Challenges, and Skill Exchange free on Community Outcome.'
  }
};

export default async function DiscoverPublicPage() {
  await ensureDatabaseHydrated();
  const catalog = getPublicDiscoveryCatalog();
  return <DiscoverPublicClient catalog={catalog} />;
}
