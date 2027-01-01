'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Share2,
  GitFork,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  MessageSquare,
  Mail
} from 'lucide-react';
import { COMPANY_SUPPORT_EMAIL, buildSupportMailto } from '@/lib/constants/legal';

interface PublicGrowthArtifactViewProps {
  kind: 'project' | 'relay' | 'exchange' | 'feedback' | 'idea' | 'proof';
  data: any;
}

export function PublicGrowthArtifactView({ kind, data }: PublicGrowthArtifactViewProps) {
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [rating, setRating] = useState(5);

  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  const authorId = data.ownerId || data.creatorId || data.authorId || data.userId || '';
  const authorName = data.ownerName || data.creatorName || data.authorName || 'Community Member';

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const callGrowth = async (action: string, payload: any, successText: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/growth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, payload })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatusMsg({
          type: 'error',
          text: res.status === 401 ? 'Sign in to complete this action (viewing is always free).' : json.error || 'Action failed.'
        });
        return;
      }
      setStatusMsg({ type: 'success', text: successText });
      setReplyText('');
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Network error.' });
    } finally {
      setBusy(false);
    }
  };

  const kindLabel: Record<typeof kind, string> = {
    project: 'Open Project',
    relay: 'Challenge Relay',
    exchange: data.kind === 'need' ? 'Skill Exchange · I Need' : 'Skill Exchange · I Can Offer',
    feedback: 'Feedback Request',
    idea: `Idea Garden · ${String(data.kind || 'idea').toUpperCase()}`,
    proof: `Skill Proof Card · ${String(data.status || 'evidence_submitted').replace('_', ' ')}`
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-[#090d16]/95 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2 text-sm font-bold text-white whitespace-nowrap">
            <ShieldCheck className="h-5 w-5 text-indigo-400" />
            <span>Community Outcome</span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{copied ? 'Copied' : 'Share Link'}</span>
            </button>
            <Link
              href={`/auth/signup?ref=${encodeURIComponent(authorId)}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
            >
              <span>Join Free</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 py-8 space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-indigo-300">{kindLabel[kind]}</span>
            <span>·</span>
            <span>By <strong className="text-slate-200">{authorName}</strong></span>
            {data.originalAuthorName && data.originalAuthorName !== authorName && (
              <>
                <span>·</span>
                <span className="text-amber-300">Remixed with credit to {data.originalAuthorName}</span>
              </>
            )}
            {typeof data.forkCount === 'number' && data.forkCount > 0 && (
              <>
                <span>·</span>
                <span className="font-mono">{data.forkCount} remixes</span>
              </>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{data.title}</h1>
          <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
            {data.question || data.summary || data.description || data.body || data.explanation}
          </p>

          {(data.goal || data.contextSummary || data.rules || data.submissionGuide) && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 space-y-1.5">
              {(data.goal || data.rules || data.contextSummary) && (
                <div>
                  <div className="font-semibold text-slate-200">
                    {kind === 'project' ? 'Goal' : kind === 'relay' ? `Rules${data.difficulty ? ` · ${data.difficulty}` : ''}` : 'Context'}
                  </div>
                  <p className="whitespace-pre-wrap">{data.goal || data.rules || data.contextSummary}</p>
                </div>
              )}
              {kind === 'relay' && data.submissionGuide && (
                <div className="pt-1 border-t border-slate-800/80">
                  <div className="font-semibold text-slate-200">How to submit</div>
                  <p className="whitespace-pre-wrap text-slate-400">{data.submissionGuide}</p>
                </div>
              )}
            </div>
          )}

          {(data.workUrl || data.evidenceUrl) && (
            <a
              href={data.workUrl || data.evidenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-3 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-950/60"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Linked Evidence / Work</span>
            </a>
          )}

          {/* Action Buttons for Fork / Remix / Join */}
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {kind === 'project' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => callGrowth('fork_project', { projectId: data.id }, 'Project remixed into your workspace with attribution!')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <GitFork className="h-3.5 w-3.5" />
                <span>Fork / Remix With Credit</span>
              </button>
            )}
            {kind === 'relay' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callGrowth('join_relay_challenge', { challengeId: data.id }, 'You joined this Challenge Relay!')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <span>Join Challenge</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callGrowth('pass_relay_challenge', { challengeId: data.id }, 'Challenge passed! Share link copied.')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Pass Challenge</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callGrowth('fork_relay_challenge', { challengeId: data.id }, 'Challenge remixed with original author credit!')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <GitFork className="h-3.5 w-3.5 text-amber-400" />
                  <span>Remix Challenge</span>
                </button>
              </>
            )}
            {kind === 'idea' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callGrowth('fork_idea', { ideaId: data.id }, 'Idea remixed with full attribution!')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <GitFork className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Fork Idea</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callGrowth('convert_idea_project', { ideaId: data.id }, 'Converted into an Open Project!')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <span>Turn Into Open Project</span>
                </button>
              </>
            )}
          </div>
        </section>

        {statusMsg && (
          <div
            className={`rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
              statusMsg.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
            }`}
          >
            {statusMsg.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Project Steps */}
        {kind === 'project' && Array.isArray(data.steps) && data.steps.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white">Steps &amp; Milestones</h2>
            <ul className="space-y-2 text-xs">
              {data.steps.map((s: any) => (
                <li key={s.id} className="flex items-center gap-2 text-slate-300">
                  <CheckCircle2 className={`h-4 w-4 shrink-0 ${s.done ? 'text-emerald-400' : 'text-slate-600'}`} />
                  <span className={s.done ? 'line-through text-slate-500' : ''}>{s.title}</span>
                  {s.milestone && <span className="text-[10px] text-indigo-300 font-mono">[{s.milestone}]</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Interactive signed-in response box for Feedback / Exchange / Proof / Idea / Relay */}
        {(kind === 'feedback' || kind === 'exchange' || kind === 'proof' || kind === 'idea' || kind === 'relay') && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-indigo-400" />
              <span>
                {kind === 'feedback'
                  ? 'Submit Structured Feedback'
                  : kind === 'exchange'
                    ? 'Propose Mutual Skill Exchange'
                    : kind === 'proof'
                      ? 'Peer Review This Skill Proof'
                      : kind === 'idea'
                        ? 'Add Refinement to Lineage'
                        : 'Submit Challenge Result'}
              </span>
            </h2>
            {(kind === 'feedback' || kind === 'proof') && (
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>Rating:</span>
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                >
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                </select>
              </div>
            )}
            <textarea
              rows={3}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write your constructive response or proposal..."
              className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || replyText.trim().length < 5}
              onClick={() => {
                if (kind === 'feedback') callGrowth('add_feedback_response', { requestId: data.id, body: replyText, rating }, 'Feedback submitted!');
                if (kind === 'exchange') callGrowth('propose_exchange', { listingId: data.id, message: replyText }, 'Exchange proposal sent!');
                if (kind === 'proof') callGrowth('review_skill_proof', { proofId: data.id, feedback: replyText, rating, recommendsVerify: rating >= 4 }, 'Peer review recorded!');
                if (kind === 'idea') callGrowth('contribute_idea', { ideaId: data.id, kind: 'refinement', body: replyText }, 'Refinement added to Contribution Lineage!');
                if (kind === 'relay') callGrowth('submit_relay_result', { challengeId: data.id, summary: replyText }, 'Challenge result submitted!');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <span>Submit (Sign In Required)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        )}

        {/* Display existing responses / lineage / submissions / reviews */}
        {(() => {
          const items =
            kind === 'feedback'
              ? data.responses
              : kind === 'idea'
                ? data.lineage
                : kind === 'relay'
                  ? data.submissions
                  : kind === 'proof'
                    ? data.reviews
                    : [];
          if (!Array.isArray(items) || items.length === 0) return null;
          return (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
              <h2 className="text-sm font-bold text-white">
                {kind === 'idea' ? 'Contribution Lineage' : kind === 'relay' ? 'Participant Results' : kind === 'proof' ? 'Peer Reviews' : 'Feedback Responses'} ({items.length})
              </h2>
              <div className="space-y-2.5">
                {items.map((it: any) => (
                  <div key={it.id} className={`rounded-xl border p-3.5 text-xs space-y-1 ${it.isBest ? 'border-emerald-500/50 bg-emerald-950/20' : 'border-slate-800 bg-slate-950/60'}`}>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-200">{it.authorName || it.reviewerName || it.userName}</span>
                      {it.isBest && <span className="text-emerald-300 font-semibold">Best Feedback</span>}
                      {it.kind && <span className="uppercase tracking-wider text-indigo-300">{it.kind}</span>}
                    </div>
                    <p className="text-slate-200 whitespace-pre-wrap">{it.body || it.feedback || it.summary}</p>
                    {it.clarificationRequest && (
                      <div className="text-[11px] text-amber-300 pt-1">Owner asked: {it.clarificationRequest}</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })()}
      </main>

      <footer className="border-t border-slate-800 bg-slate-950 py-5 px-4 text-xs text-slate-500">
        <div className="mx-auto max-w-4xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/support" className="hover:text-white">Support</Link>
          </div>
          <a href={buildSupportMailto('Community Outcome Public Link Inquiry')} className="inline-flex items-center gap-1.5 font-mono hover:text-indigo-300">
            <Mail className="h-3.5 w-3.5" />
            <span>{COMPANY_SUPPORT_EMAIL}</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
