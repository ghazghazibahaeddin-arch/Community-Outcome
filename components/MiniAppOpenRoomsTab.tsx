'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Language, OpenRoom, OpenRoomType } from '@/lib/types';
import { ExternalLink, MessageSquare, Plus, RefreshCw, Send, Share2, Vote } from 'lucide-react';

interface MiniAppOpenRoomsTabProps {
  lang: Language;
}

const ROOM_TYPES: Array<{ id: OpenRoomType; en: string; ar: string }> = [
  { id: 'help_decide', en: 'Help Me Decide', ar: 'ساعدني في القرار' },
  { id: 'review_work', en: 'Review My Work', ar: 'راجع عملي' },
  { id: 'improve_idea', en: 'Improve My Idea', ar: 'طوّر فكرتي' },
  { id: 'quick_vote', en: 'Quick Vote', ar: 'تصويت سريع' },
  { id: 'brainstorm', en: 'Brainstorm', ar: 'عصف ذهني' }
];

export function MiniAppOpenRoomsTab({ lang }: MiniAppOpenRoomsTabProps) {
  const isAr = lang === 'ar';
  const [rooms, setRooms] = useState<OpenRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [type, setType] = useState<OpenRoomType>('help_decide');
  const [title, setTitle] = useState('');
  const [question, setQuestion] = useState('');
  const [optionsText, setOptionsText] = useState('');
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [renderNowMs, setRenderNowMs] = useState<number>(() => Date.now());

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/growth', { credentials: 'include', cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json?.success && json?.data?.rooms) {
        setRooms(json.data.rooms);
      } else if (!res.ok) {
        setNotice({ type: 'err', text: json?.error || (isAr ? 'يرجى تسجيل الدخول لإدارة الغرف.' : 'Sign in to manage Open Rooms.') });
      }
    } catch {
      setNotice({ type: 'err', text: isAr ? 'تعذر تحميل الغرف المفتوحة حالياً.' : 'Could not load Open Rooms right now.' });
    } finally {
      setLoading(false);
    }
  }, [isAr]);

  useEffect(() => {
    const clockTimer = window.setInterval(() => setRenderNowMs(Date.now()), 60_000);
    return () => window.clearInterval(clockTimer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/growth', { credentials: 'include', cache: 'no-store' });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && json?.success && json?.data?.rooms) {
          setRooms(json.data.rooms);
        } else if (!res.ok) {
          setNotice({ type: 'err', text: json?.error || (isAr ? 'يرجى تسجيل الدخول لإدارة الغرف.' : 'Sign in to manage Open Rooms.') });
        }
      } catch {
        if (!cancelled) {
          setNotice({ type: 'err', text: isAr ? 'تعذر تحميل الغرف المفتوحة حالياً.' : 'Could not load Open Rooms right now.' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAr]);

  const callGrowth = async (action: string, payload: Record<string, any>, okMsg: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/growth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, payload })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.error || (isAr ? 'تعذر تنفيذ الإجراء.' : 'Action failed.') });
        return false;
      }
      setNotice({ type: 'ok', text: okMsg });
      await loadRooms();
      return true;
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Network error.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent, submitStatus: 'draft' | 'open' = 'open') => {
    e.preventDefault();
    const opts = optionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        const sep = line.indexOf('|');
        if (sep === -1) return { label: line };
        const label = line.slice(0, sep).trim();
        const url = line.slice(sep + 1).trim();
        return url ? { label, url } : { label };
      });
    const ok = await callGrowth(
      'create_room',
      { type, scope: 'public', status: submitStatus, title, question, options: opts, allowGuestVote: true, allowGuestComment: true },
      submitStatus === 'draft'
        ? isAr ? 'تم حفظ الغرفة كمسودة خاصة.' : 'Room saved as a private draft.'
        : isAr ? 'تم إنشاء الغرفة المفتوحة!' : 'Open Room created!'
    );
    if (ok) {
      setTitle('');
      setQuestion('');
      setOptionsText('');
      setShowCreate(false);
    }
  };

  const getRoomUrl = (roomId: string) =>
    typeof window !== 'undefined' ? `${window.location.origin}/room/${encodeURIComponent(roomId)}` : `/room/${encodeURIComponent(roomId)}`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Vote className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            {isAr ? `الغرف المفتوحة (${rooms.length})` : `Open Rooms (${rooms.length})`}
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={loadRooms}
            className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 min-h-[38px]"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white min-h-[38px]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showCreate ? (isAr ? 'إغلاق' : 'Close') : isAr ? 'غرفة جديدة' : 'New Room'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className={`rounded-xl border p-2.5 text-xs ${notice.type === 'ok' ? 'border-emerald-700/50 bg-emerald-950/40 text-emerald-200' : 'border-rose-700/50 bg-rose-950/40 text-rose-200'}`}>
          {notice.text}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as OpenRoomType)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            {ROOM_TYPES.map((t) => (
              <option key={t.id} value={t.id}>{isAr ? t.ar : t.en}</option>
            ))}
          </select>
          <input
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isAr ? 'عنوان الغرفة...' : 'Room title...'}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <textarea
            required
            minLength={5}
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={isAr ? 'ما السؤال أو القرار؟' : 'What decision or feedback do you need?'}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          {(type === 'help_decide' || type === 'quick_vote') && (
            <textarea
              rows={3}
              required
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              placeholder={
                isAr
                  ? 'خيار واحد في كل سطر (أو: خيار | https://رابط-صورة)'
                  : 'One option per line (or: Label | https://image-url)'
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-bold text-white min-h-[40px]"
            >
              {isAr ? 'نشر الغرفة' : 'Publish Room'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={(e) => void handleCreate(e as unknown as React.FormEvent, 'draft')}
              className="rounded-lg border border-slate-700 bg-slate-950 py-2 text-xs font-semibold text-slate-200 min-h-[40px]"
            >
              {isAr ? 'حفظ مسودة' : 'Save Draft'}
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-300">
        <span>{isAr ? 'تصفح كل الغرف والمشاريع والتحديات العامة' : 'Browse all public rooms, projects & challenges'}</span>
        <Link href="/discover" className="text-sky-400 font-semibold hover:underline shrink-0">
          {isAr ? 'اكتشف' : 'Discover'} →
        </Link>
      </div>

      {loading && rooms.length === 0 ? (
        <div className="rounded-xl border border-slate-800 p-5 text-center text-xs text-slate-400">
          {isAr ? 'جارٍ التحميل...' : 'Loading Open Rooms...'}
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
          {isAr ? 'لا توجد غرف مفتوحة بعد. أنشئ أول غرفة وشارك رابطها في مجموعتك!' : 'No Open Rooms yet. Create one and share the link in your group!'}
        </div>
      ) : (
        rooms.map((rm) => {
          const url = getRoomUrl(rm.id);
          const shareTg = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(rm.title)}`;
          const isExpired = Boolean(rm.expiresAt && new Date(rm.expiresAt).getTime() < renderNowMs);
          const statusLabel = isExpired ? 'EXPIRED' : rm.status.toUpperCase();
          return (
            <div key={rm.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                <span className="uppercase text-sky-300">{String(rm.type).replace('_', ' ')}</span>
                <div className="flex items-center gap-1.5">
                  <span>{rm.votes.length}v · {rm.responses.length}r</span>
                  <span className={`rounded border px-1.5 py-0.5 font-bold ${
                    isExpired
                      ? 'border-rose-600/40 bg-rose-950/40 text-rose-300'
                      : rm.status === 'draft'
                        ? 'border-amber-600/40 bg-amber-950/40 text-amber-300'
                        : rm.status === 'open'
                          ? 'border-emerald-600/40 bg-emerald-950/40 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}>
                    {statusLabel}
                  </span>
                </div>
              </div>
              <h3 className="text-sm font-bold text-white">{rm.title}</h3>
              <p className="text-xs text-slate-300">{rm.question}</p>

              {rm.options.length > 0 && (
                <div className="space-y-1.5">
                  {rm.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy || rm.status !== 'open'}
                      onClick={() => callGrowth('vote_room', { roomId: rm.id, optionId: opt.id }, isAr ? 'تم تسجيل صوتك!' : 'Vote recorded!')}
                      className="w-full flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 hover:border-sky-500/60 px-3 py-2 text-xs text-white"
                    >
                      <span className="truncate">{opt.label}</span>
                      <span className="font-mono text-sky-300 shrink-0">{opt.voteCount}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex gap-1.5">
                <input
                  value={replyDraft[rm.id] || ''}
                  onChange={(e) => setReplyDraft((m) => ({ ...m, [rm.id]: e.target.value }))}
                  placeholder={isAr ? 'أضف ملاحظة أو فكرة...' : 'Add a quick note or idea...'}
                  className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={busy || (replyDraft[rm.id] || '').trim().length < 3}
                  onClick={async () => {
                    const body = (replyDraft[rm.id] || '').trim();
                    const ok = await callGrowth('respond_room', { roomId: rm.id, body, kind: 'feedback' }, isAr ? 'تم إرسال ردك!' : 'Response posted!');
                    if (ok) setReplyDraft((m) => ({ ...m, [rm.id]: '' }));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                {rm.status !== 'draft' && (
                  <>
                    <Link href={`/room/${encodeURIComponent(rm.id)}`} className="inline-flex items-center gap-1 text-sky-300 hover:underline">
                      <ExternalLink className="h-3 w-3" />
                      <span>{isAr ? 'فتح الغرفة' : 'Open Page'}</span>
                    </Link>
                    <a
                      href={shareTg}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        const tgApp = (window as any)?.Telegram?.WebApp;
                        if (typeof tgApp?.openTelegramLink === 'function') {
                          e.preventDefault();
                          tgApp.openTelegramLink(shareTg);
                        }
                        void fetch(`/api/public/growth/room/${encodeURIComponent(rm.id)}`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'include',
                          body: JSON.stringify({ action: 'share' })
                        }).catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 text-[#54bbf0] hover:underline"
                    >
                      <Send className="h-3 w-3" />
                      <span>{isAr ? 'مشاركة في تيليغرام' : 'Share in TG'}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(url).catch(() => {});
                        void fetch(`/api/public/growth/room/${encodeURIComponent(rm.id)}`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'include',
                          body: JSON.stringify({ action: 'share' })
                        }).catch(() => {});
                        setNotice({ type: 'ok', text: isAr ? 'تم نسخ رابط الغرفة!' : 'Room link copied!' });
                      }}
                      className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                    >
                      <Share2 className="h-3 w-3" />
                      <span>{isAr ? 'نسخ الرابط' : 'Copy Link'}</span>
                    </button>
                  </>
                )}
                {rm.status === 'draft' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => callGrowth('update_room_status', { roomId: rm.id, status: 'open' }, isAr ? 'تم نشر الغرفة!' : 'Room published!')}
                    className="rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white"
                  >
                    {isAr ? 'نشر الآن' : 'Publish'}
                  </button>
                )}
                {rm.status === 'open' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => callGrowth('update_room_status', { roomId: rm.id, status: 'draft' }, isAr ? 'تم سحب النشر (مسودة).' : 'Reverted to draft.')}
                    className="text-amber-300 hover:underline"
                  >
                    {isAr ? 'سحب النشر' : 'Unpublish'}
                  </button>
                )}
                {(rm.status === 'open' || rm.status === 'closed') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => callGrowth('update_room_status', { roomId: rm.id, status: rm.status === 'open' ? 'closed' : 'open' }, isAr ? 'تم تحديث الحالة.' : 'Status updated.')}
                    className="text-slate-300 hover:underline"
                  >
                    {rm.status === 'open' ? (isAr ? 'إغلاق' : 'Close') : (isAr ? 'إعادة فتح' : 'Reopen')}
                  </button>
                )}
                {rm.status !== 'archived' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => callGrowth('update_room_status', { roomId: rm.id, status: 'archived' }, isAr ? 'تمت الأرشفة.' : 'Room archived.')}
                    className="text-slate-400 hover:underline"
                  >
                    {isAr ? 'أرشفة' : 'Archive'}
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
