import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getOwnerProposalByCode } from '@/lib/services/growthEngineService';
import { ShieldCheck, CheckCircle2, ArrowRight, Layers, Users, Lock } from 'lucide-react';
import { COMPANY_SUPPORT_EMAIL } from '@/lib/constants/legal';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  await ensureDatabaseHydrated();
  const prop = getOwnerProposalByCode(code, { markViewed: false });
  if (!prop) return { title: 'Integration Proposal Not Found | Community Outcome' };
  return {
    title: `Connect ${prop.groupName} (${prop.platform}) | Community Outcome`,
    description: `${prop.proposerName} suggested connecting ${prop.groupName} to Community Outcome for structured requests, verified contributions, events, and Open Rooms.`,
    openGraph: {
      title: `Integration Proposal for ${prop.groupName}`,
      description: 'Independent workspace per Telegram group or Discord server. Members remain free always.'
    }
  };
}

export default async function IntegrateProposalPage({
  params
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  await ensureDatabaseHydrated();
  const prop = getOwnerProposalByCode(code);
  if (!prop) notFound();

  const platformLabel = prop.platform === 'discord' ? 'Discord Server' : 'Telegram Group';

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-[#070b14]/95 px-4 h-14 flex items-center justify-between max-w-4xl mx-auto w-full">
        <Link href="/" className="flex items-center gap-2 text-sm font-bold text-white">
          <ShieldCheck className="h-5 w-5 text-indigo-400" />
          <span>Community Outcome</span>
        </Link>
        <Link href="/discover" className="text-xs text-slate-300 hover:text-white">
          Explore Public Platform
        </Link>
      </header>

      <main className="flex-1 mx-auto max-w-3xl w-full px-4 py-10 space-y-6">
        <section className="rounded-2xl border border-indigo-500/30 bg-slate-900/60 p-6 sm:p-8 space-y-4">
          <div className="text-xs font-mono text-emerald-300">
            Proposal Code: {prop.proposalCode} · Status: {prop.status.toUpperCase()}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            Bring Community Outcome to <span className="text-indigo-300">{prop.groupName}</span>
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            <strong>{prop.proposerName}</strong> suggested connecting this <strong>{platformLabel}</strong> to organize help requests, tasks, verified contributions, events, and Open Rooms in one place.
          </p>
          {prop.note && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300 italic">
              &ldquo;{prop.note}&rdquo;
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1">
              <Users className="h-4 w-4 text-emerald-400" />
              <div className="font-bold text-white">Members Always Free</div>
              <p className="text-slate-400">Personal goals, portfolios, and Open Rooms never cost members anything.</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1">
              <Layers className="h-4 w-4 text-sky-400" />
              <div className="font-bold text-white">Independent Workspace</div>
              <p className="text-slate-400">Each {platformLabel} gets its own isolated members, settings, analytics, and optional billing.</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1">
              <Lock className="h-4 w-4 text-amber-400" />
              <div className="font-bold text-white">Owner Verified Only</div>
              <p className="text-slate-400">Regular members cannot bind your group. Admin verification is required before creation.</p>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs text-slate-300 pt-2">
            {[
              'Structured Help Requests & Offers Matching',
              'Verified Contribution Ledger & Member Passports',
              'Events, RSVP, Polls & Poll2Plan',
              '19 Discover & Play Activities + Open Rooms'
            ].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-3 pt-4">
            <Link
              href={`/auth/signup?onboarding=owner&proposal=${encodeURIComponent(prop.proposalCode)}`}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-xs font-bold text-white"
            >
              <span>Verify Ownership &amp; Connect {platformLabel}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/discover"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 hover:bg-slate-900 px-5 py-2.5 text-xs font-semibold text-slate-200"
            >
              <span>Preview Public Platform First</span>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800 py-5 px-4 text-center text-xs text-slate-500">
        Zero automated spam was sent to this group. Questions? <a href={`mailto:${COMPANY_SUPPORT_EMAIL}`} className="text-indigo-400 hover:underline">{COMPANY_SUPPORT_EMAIL}</a>
      </footer>
    </div>
  );
}
