'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertCircle,
  Share2,
  ExternalLink,
  ArrowRight,
  MessageSquare,
  ShieldCheck,
  Vote,
  Mail
} from 'lucide-react';
import { COMPANY_SUPPORT_EMAIL, buildSupportMailto } from '@/lib/constants/legal';

interface RoomOption {
  id: string;
  label: string;
  description?: string;
  url?: string;
  voteCount: number;
}

interface RoomResponseItem {
  id: string;
  authorName: string;
  body: string;
  kind: string;
  resourceUrl?: string;
  createdAt: string;
}

export interface PublicRoomData {
  id: string;
  type: string;
  title: string;
  question: string;
  description?: string;
  materialUrl?: string;
  options: RoomOption[];
  totalVotes: number;
  resultsHidden?: boolean;
  resultsVisibility?: 'always' | 'after_vote' | 'after_close';
  responses: RoomResponseItem[];
  allowGuestVote: boolean;
  allowGuestComment: boolean;
  allowReason?: boolean;
  allowVoteChange?: boolean;
  status: string;
  expiresAt?: string;
  ownerId: string;
  ownerName: string;
  viewCount: number;
  createdAt: string;
}

const TYPE_LABELS: Record<string, string> = {
  help_decide: 'Help Me Decide',
  review_work: 'Review My Work',
  improve_idea: 'Improve My Idea',
  quick_vote: 'Quick Vote',
  brainstorm: 'Brainstorm Together'
};

export function RoomPublicClient({ initialRoom }: { initialRoom: PublicRoomData }) {
  const [room, setRoom] = useState<PublicRoomData>(initialRoom);
  const [selectedOption, setSelectedOption] = useState<string>('');
  const [reason, setReason] = useState('');
  const [guestName, setGuestName] = useState('');
  const [responseBody, setResponseBody] = useState('');
  const [responseKind, setResponseKind] = useState<'feedback' | 'suggestion' | 'step' | 'idea' | 'collab_offer'>('feedback');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      void fetch(`/api/public/growth/room/${encodeURIComponent(room.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'share' })
      }).catch(() => {});
    } catch {
      // ignore
    }
  };

  const handleVote = async (optionId: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/public/growth/room/${encodeURIComponent(room.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'vote',
          optionId,
          reason: reason.trim() || undefined,
          authorName: guestName.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'Could not record vote.' });
        return;
      }
      setRoom(json.data);
      setSelectedOption(optionId);
      setReason('');
      setFeedback({ type: 'success', text: 'Vote recorded! Thank you for helping.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error voting.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRespond = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!responseBody.trim()) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/public/growth/room/${encodeURIComponent(room.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'respond',
          body: responseBody.trim(),
          kind: responseKind,
          authorName: guestName.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'Could not post response.' });
        return;
      }
      setRoom(json.data);
      setResponseBody('');
      setFeedback({ type: 'success', text: 'Your response is live!' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error responding.' });
    } finally {
      setLoading(false);
    }
  };

  const totalVotes = Math.max(1, room.totalVotes);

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
              onClick={handleCopyShare}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{copied ? 'Link Copied' : 'Share'}</span>
            </button>
            <Link
              href="/discover"
              className="hidden sm:inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              Discover
            </Link>
            <Link
              href={`/auth/signup?ref=${encodeURIComponent(room.ownerId)}&room=${encodeURIComponent(room.id)}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
            >
              <span>Create Your Room</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 py-8 space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-indigo-300">{TYPE_LABELS[room.type] || 'Open Room'}</span>
            <span>·</span>
            <span>Hosted by <strong className="text-slate-200">{room.ownerName}</strong></span>
            <span>·</span>
            <span>{room.status === 'open' ? 'Open for responses' : 'Closed'}</span>
            <span>·</span>
            <span className="font-mono">{room.viewCount} views</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{room.title}</h1>
          <p className="text-base text-slate-200 font-medium leading-relaxed">{room.question}</p>
          {room.description && (
            <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-wrap">{room.description}</p>
          )}
          {room.materialUrl && (
            <a
              href={room.materialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-3 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-950/60"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Inspect Attached Material</span>
            </a>
          )}
        </div>

        {feedback && (
          <div
            className={`rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Voting Options */}
        {room.options.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Vote className="h-4 w-4 text-emerald-400" />
                <span>Vote &amp; Explain Your Choice</span>
              </h2>
              <span className="text-xs font-mono text-slate-400">{room.totalVotes} total votes</span>
            </div>

            {room.status === 'open' && !room.allowGuestVote && (
              <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2">
                Sign in may be required to vote in this room.
              </p>
            )}

            {room.resultsHidden && (
              <p className="text-xs text-sky-300 bg-sky-950/30 border border-sky-500/30 rounded-lg px-3 py-2">
                {room.resultsVisibility === 'after_close'
                  ? 'Results are hidden until the host closes this room.'
                  : 'Results will unlock right after you cast your vote.'}
              </p>
            )}

            {room.status === 'open' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Your name (optional for guests)"
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
                {room.allowReason !== false && (
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why this option? (optional)"
                    className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                )}
              </div>
            )}

            <div className="space-y-3">
              {room.options.map((opt) => {
                const pct = Math.round((opt.voteCount / totalVotes) * 100);
                const chosen = selectedOption === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl border p-4 space-y-2 transition-colors ${
                      chosen ? 'border-emerald-500/60 bg-emerald-950/20' : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="text-sm font-semibold text-white">{opt.label}</div>
                        {opt.description && <div className="text-xs text-slate-400">{opt.description}</div>}
                        {opt.url && /^https?:\/\//i.test(opt.url) && (
                          <div className="pt-1 space-y-1.5">
                            {/\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(opt.url) && (
                              <img
                                src={opt.url}
                                alt={opt.label}
                                loading="lazy"
                                className="max-h-40 rounded-lg border border-slate-800 bg-slate-900 object-contain"
                              />
                            )}
                            <a
                              href={opt.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>View Attachment</span>
                            </a>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {!room.resultsHidden && (
                          <span className="text-xs font-mono text-slate-300 tabular-nums">
                            {opt.voteCount} ({pct}%)
                          </span>
                        )}
                        {room.status === 'open' && (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => handleVote(opt.id)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {selectedOption && room.allowVoteChange ? 'Switch Vote' : 'Vote'}
                          </button>
                        )}
                      </div>
                    </div>
                    {!room.resultsHidden && (
                      <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${room.totalVotes > 0 ? pct : 0}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Responses & Ideas */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-indigo-400" />
            <span>Responses, Feedback &amp; Ideas ({room.responses.length})</span>
          </h2>

          {room.status === 'open' && !room.allowGuestComment && (
            <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2">
              Sign in may be required to post a response in this room.
            </p>
          )}

          {room.status === 'open' && (
            <form onSubmit={handleRespond} className="space-y-3 border-b border-slate-800 pb-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Display name (optional)"
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
                <select
                  value={responseKind}
                  onChange={(e) => setResponseKind(e.target.value as any)}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="feedback">Feedback</option>
                  <option value="suggestion">Suggestion</option>
                  <option value="step">Action Step</option>
                  <option value="idea">New Idea</option>
                  <option value="collab_offer">Offer to Collaborate</option>
                </select>
              </div>
              <textarea
                rows={3}
                required
                minLength={3}
                value={responseBody}
                onChange={(e) => setResponseBody(e.target.value)}
                placeholder="Share constructive feedback, a sharper option, or an idea..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <span>Post Response</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {room.responses.length === 0 ? (
            <p className="text-xs text-slate-500">No responses yet — be the first to contribute!</p>
          ) : (
            <div className="space-y-3">
              {room.responses.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-200">{r.authorName}</span>
                    <span className="uppercase tracking-wider text-indigo-300">{r.kind.replace('_', ' ')}</span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">{r.body}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Natural Value-First CTA */}
        <section className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">Need fast feedback, votes, or brainstorms on your own work?</h3>
            <p className="text-xs text-slate-400">
              Create your own free Open Room in seconds — no community or subscription required.
            </p>
          </div>
          <Link
            href={`/auth/signup?ref=${encodeURIComponent(room.ownerId)}&room=${encodeURIComponent(room.id)}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs font-bold text-white whitespace-nowrap shrink-0"
          >
            <span>Start Free on Community Outcome</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </main>

      <footer className="border-t border-slate-800 bg-slate-950 py-5 px-4 text-xs text-slate-500">
        <div className="mx-auto max-w-4xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/support" className="hover:text-white">Support</Link>
          </div>
          <a href={buildSupportMailto('Open Room Inquiry')} className="inline-flex items-center gap-1.5 font-mono hover:text-indigo-300">
            <Mail className="h-3.5 w-3.5" />
            <span>{COMPANY_SUPPORT_EMAIL}</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
