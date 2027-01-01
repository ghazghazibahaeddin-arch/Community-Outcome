import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicOutcomeView } from '@/lib/services/growthEngineService';
import { ArrowLeft, CheckCircle2, ExternalLink, Users } from 'lucide-react';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ matchId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { matchId } = await params;
  const data = getPublicOutcomeView(matchId);
  if (!data) return { title: 'Outcome Record Not Found — Community Outcome' };
  const desc = data.outcomeSummary.slice(0, 160);
  return {
    title: `Outcome: ${data.listingTitle} — Community Outcome`,
    description: desc,
    openGraph: {
      title: `Completed Skill Exchange: ${data.listingTitle}`,
      description: desc,
      type: 'article'
    }
  };
}

export default async function ExchangeOutcomeRecordPage({ params }: { params: Promise<{ matchId: string }> }) {
  await ensureDatabaseHydrated();
  const { matchId } = await params;
  const data = getPublicOutcomeView(matchId);
  if (!data) notFound();

  const completedLabel = (() => {
    const d = new Date(data.completedAt);
    return Number.isNaN(d.getTime()) ? data.completedAt.slice(0, 10) : d.toISOString().slice(0, 10);
  })();

  return (
    <main className="min-h-screen bg-[#020617] text-slate-100 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <Link href="/discover" className="inline-flex items-center gap-1.5 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Discover Community Outcome</span>
          </Link>
          <span className="font-mono text-emerald-300">Mutually Completed</span>
        </div>

        <article className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/30 via-slate-900/70 to-slate-950 p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>Skill Exchange Outcome Record</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono text-slate-400">{completedLabel}</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {data.listingTitle}
          </h1>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Recorded Outcome
            </div>
            <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
              {data.outcomeSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-400" />
              <span>
                {data.initiatorName} &amp; {data.recipientName}
              </span>
            </span>
            {data.skills.map((skill) => (
              <span
                key={skill}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300"
              >
                {skill}
              </span>
            ))}
          </div>

          <p className="text-[11px] text-slate-400">
            Both participants confirmed completion independently. Private contact information is never shown on public Outcome Records.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800/80 text-xs">
            <Link
              href={`/exchange/${encodeURIComponent(data.offerListingId)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 font-semibold text-sky-300 hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>View Original Exchange</span>
            </Link>
            {data.outcomeUrl && (
              <a
                href={data.outcomeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 font-bold text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Evidence</span>
              </a>
            )}
          </div>
        </article>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            <div className="font-bold text-white">Want to collaborate or build your own Outcome Portfolio?</div>
            <div className="text-slate-400 mt-0.5">Personal accounts are free — no community or credit card required.</div>
          </div>
          <Link
            href="/discover"
            className="shrink-0 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white text-center"
          >
            Explore Free
          </Link>
        </section>
      </div>
    </main>
  );
}
