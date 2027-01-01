'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { Language } from '@/lib/types';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  GitFork,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2
} from 'lucide-react';

interface Props {
  communityId: string;
  lang: Language;
  onOpenBilling?: () => void;
}

interface MatchingRule {
  id: string;
  name: string;
  minScore: number;
  requiredTags: string[];
  preferredHelpTypes: string[];
  autoPrioritizeUrgent: boolean;
  maxSuggestions: number;
  active: boolean;
}

interface MatchPair {
  requestId: string;
  requestTitle: string;
  offerId: string;
  offerTitle: string;
  offerSource: string;
  score: number;
  reasons: string[];
  urgent: boolean;
  appliedRuleName: string;
}

interface SlaItem {
  id: string;
  sourceType: string;
  sourceId: string;
  title: string;
  summary: string;
  severity: 'normal' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'escalated' | 'resolved';
  slaHours: number;
  dueAt: string;
  slaState: 'on_track' | 'at_risk' | 'breached' | 'resolved';
  remainingHours: number;
  resolutionNote?: string;
}

interface ExportRec {
  id: string;
  exportType: 'trustgraph' | 'audit_compliance';
  format: 'json' | 'csv';
  recordCount: number;
  checksumSha256: string;
  createdAt: string;
}

function triggerDownload(filename: string, mimeType: string, content: string) {
  if (typeof window === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ProStudioAdvancedPanels: React.FC<Props> = ({ communityId, lang, onOpenBilling }) => {
  const isRtl = lang === 'ar';
  const [subTab, setSubTab] = useState<'matching' | 'trustgraph' | 'disputes' | 'audit'>('matching');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [proEntitled, setProEntitled] = useState(false);
  const [entitlementSource, setEntitlementSource] = useState('free');
  const [rules, setRules] = useState<MatchingRule[]>([]);
  const [disputeQueue, setDisputeQueue] = useState<SlaItem[]>([]);
  const [trustPreview, setTrustPreview] = useState<{ nodeCount: number; edgeCount: number; nodes: Array<{ userId: string; displayName: string; trustScore: number; verifiedContributions: number; mutualExchanges: number }> }>({ nodeCount: 0, edgeCount: 0, nodes: [] });
  const [exportsList, setExportsList] = useState<ExportRec[]>([]);
  const [auditCount, setAuditCount] = useState(0);

  // Matching Builder form
  const [ruleName, setRuleName] = useState('');
  const [ruleMinScore, setRuleMinScore] = useState(35);
  const [ruleTags, setRuleTags] = useState('');
  const [ruleHelpTypes, setRuleHelpTypes] = useState('');
  const [ruleUrgent, setRuleUrgent] = useState(true);
  const [ruleMax, setRuleMax] = useState(10);
  const [matchResults, setMatchResults] = useState<MatchPair[]>([]);

  // SLA Dispute form
  const [slaTitle, setSlaTitle] = useState('');
  const [slaSummary, setSlaSummary] = useState('');
  const [slaSeverity, setSlaSeverity] = useState<'normal' | 'high' | 'critical'>('normal');
  const [slaHours, setSlaHours] = useState(48);
  const [slaNoteById, setSlaNoteById] = useState<Record<string, string>>({});

  // Audit Export filter state
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditActorFilter, setAuditActorFilter] = useState('');
  const [auditFromDate, setAuditFromDate] = useState('');
  const [auditToDate, setAuditToDate] = useState('');

  const loadSnapshot = useCallback(async () => {
    if (!communityId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/pro-studio?communityId=${encodeURIComponent(communityId)}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setProEntitled(Boolean(json.data.proEntitled));
        setEntitlementSource(String(json.data.entitlementSource || 'free'));
        setRules(Array.isArray(json.data.rules) ? json.data.rules : []);
        setDisputeQueue(Array.isArray(json.data.disputeQueue) ? json.data.disputeQueue : []);
        setTrustPreview(json.data.trustGraphPreview || { nodeCount: 0, edgeCount: 0, nodes: [] });
        setExportsList(Array.isArray(json.data.exports) ? json.data.exports : []);
        setAuditCount(Number(json.data.auditCount || 0));
      } else {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذّر تحميل أدوات Pro Studio.' : 'Failed to load Pro Studio tools.') });
      }
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'خطأ في الاتصال بالخادم.' : 'Network error loading Pro Studio.' });
    } finally {
      setLoading(false);
    }
  }, [communityId, isRtl]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSnapshot();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSnapshot]);

  const postAction = async (action: string, payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/pro-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, communityId, payload })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذّر تنفيذ الإجراء.' : 'Action failed.') });
        return null;
      }
      if (okMsg) setNotice({ type: 'ok', text: okMsg });
      await loadSnapshot();
      return json.result;
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'خطأ في الشبكة.' : 'Network error.' });
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="rounded-2xl border border-indigo-500/30 bg-[#0d1422] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-400" />
            <span>{isRtl ? 'أدوات Pro Studio التشغيلية المتقدمة' : 'Pro Studio Operational Suites'}</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? 'منشئ المطابقة، تصدير TrustGraph، صف النزاعات SLA، وتصدير الامتثال والتدقيق (SHA-256).'
              : 'Matching Builder, TrustGraph Export, Disputes SLA Queue, and Audit Compliance Export (SHA-256).'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded border px-2 py-0.5 text-[10px] font-mono uppercase ${proEntitled ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300' : 'border-amber-500/40 bg-amber-950/40 text-amber-300'}`}>
            {proEntitled ? `Unlocked (${entitlementSource})` : 'Free — Read Preview'}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSnapshot()}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {!proEntitled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>{isRtl ? 'يلزم اشتراك Community Pro أو تجربة Pro Studio النشطة لحفظ القواعد وتصدير التقارير وإدارة SLA.' : 'Community Pro or an active Pro Studio Trial is required to save rules, manage SLA cases, or generate exports.'}</span>
          </div>
          {onOpenBilling && (
            <button type="button" onClick={onOpenBilling} className="rounded bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-slate-950">
              {isRtl ? 'ترقية المساحة' : 'View Pro'}
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${notice.type === 'ok' ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' : 'border-rose-500/40 bg-rose-950/30 text-rose-300'}`}>
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {([
          ['matching', isRtl ? 'منشئ المطابقة' : 'Matching Builder', GitFork],
          ['trustgraph', isRtl ? 'تصدير TrustGraph' : 'TrustGraph Export', ShieldCheck],
          ['disputes', isRtl ? `النزاعات SLA (${disputeQueue.length})` : `Disputes SLA (${disputeQueue.length})`, Scale],
          ['audit', isRtl ? `تصدير التدقيق (${auditCount})` : `Audit Export (${auditCount})`, FileText]
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${subTab === key ? 'border-indigo-500/60 bg-indigo-950/50 text-indigo-200' : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-white'}`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 1. REQUESTS & MATCHING BUILDER */}
      {subTab === 'matching' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await postAction(
                'save_matching_rule',
                {
                  name: ruleName,
                  minScore: ruleMinScore,
                  requiredTags: ruleTags,
                  preferredHelpTypes: ruleHelpTypes,
                  autoPrioritizeUrgent: ruleUrgent,
                  maxSuggestions: ruleMax
                },
                isRtl ? 'تم حفظ قاعدة المطابقة بنجاح.' : 'Matching rule saved.'
              );
              if (res) { setRuleName(''); setRuleTags(''); setRuleHelpTypes(''); }
            }}
            className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 h-fit"
          >
            <h4 className="text-xs font-bold text-white">{isRtl ? 'إنشاء قاعدة مطابقة جديدة' : 'Create Matching Rule'}</h4>
            <input required minLength={3} value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder={isRtl ? 'اسم القاعدة (مثال: مراجعة الكود العاجلة)' : 'Rule name (e.g. Urgent Code Reviews)'} className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white" />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-slate-400">
                {isRtl ? 'أدنى درجة (10-100)' : 'Min Score (10-100)'}
                <input type="number" min={10} max={100} value={ruleMinScore} onChange={(e) => setRuleMinScore(Number(e.target.value))} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white" />
              </label>
              <label className="text-[10px] text-slate-400">
                {isRtl ? 'أقصى نتائج' : 'Max Results'}
                <input type="number" min={1} max={50} value={ruleMax} onChange={(e) => setRuleMax(Number(e.target.value))} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white" />
              </label>
            </div>
            <input value={ruleTags} onChange={(e) => setRuleTags(e.target.value)} placeholder={isRtl ? 'وسوم مطلوبة (فاصلة)' : 'Required tags (comma-separated)'} className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white" />
            <input value={ruleHelpTypes} onChange={(e) => setRuleHelpTypes(e.target.value)} placeholder={isRtl ? 'أنواع المساعدة المفضلة (review, coaching)' : 'Preferred help types (review, coaching)'} className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white" />
            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input type="checkbox" checked={ruleUrgent} onChange={(e) => setRuleUrgent(e.target.checked)} className="accent-indigo-500" />
              <span>{isRtl ? 'تعزيز أولوية الطلبات العاجلة' : 'Boost urgent requests priority'}</span>
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || !proEntitled} className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 py-1.5 text-xs font-bold text-white">
                <Plus className="h-3.5 w-3.5" /><span>{isRtl ? 'حفظ القاعدة' : 'Save Rule'}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await postAction('run_matching_preview', {}, isRtl ? 'تم تشغيل معاينة المطابقة.' : 'Matching preview completed.');
                  if (res?.matches) setMatchResults(res.matches);
                }}
                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 text-xs font-semibold text-emerald-300"
              >
                <Play className="h-3 w-3" /><span>{isRtl ? 'تشغيل' : 'Preview'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase text-slate-400">{isRtl ? `القواعد المحفوظة (${rules.length})` : `Saved Rules (${rules.length})`}</div>
              {rules.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-400">{isRtl ? 'لا توجد قواعد مخصصة بعد — يمكنك استخدام المعاينة الافتراضية.' : 'No custom rules yet — preview uses the default overlap baseline.'}</div>
              ) : rules.map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">{r.name} <span className="font-mono text-[10px] text-indigo-300">≥{r.minScore}%</span></div>
                    <div className="text-[10px] text-slate-400">{r.requiredTags.length ? `tags: ${r.requiredTags.join(', ')}` : 'all tags'} · max {r.maxSuggestions}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={busy || !proEntitled} onClick={() => void postAction('toggle_matching_rule', { ruleId: r.id, active: !r.active }, r.active ? 'Rule paused.' : 'Rule activated.')} className={`rounded border px-2 py-0.5 text-[10px] font-bold ${r.active ? 'border-emerald-500/40 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>
                      {r.active ? (isRtl ? 'نشطة' : 'Active') : (isRtl ? 'متوقفة' : 'Paused')}
                    </button>
                    <button type="button" disabled={busy || !proEntitled} onClick={() => void postAction('delete_matching_rule', { ruleId: r.id }, 'Rule deleted.')} className="text-rose-400 hover:text-rose-300 p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {matchResults.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <div className="text-[11px] font-bold uppercase text-emerald-300">{isRtl ? `نتائج المطابقة (${matchResults.length})` : `Matched Pairs (${matchResults.length})`}</div>
                {matchResults.map((m) => (
                  <div key={`${m.requestId}-${m.offerId}`} className="rounded border border-emerald-500/20 bg-emerald-950/15 p-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{m.requestTitle} ↔ {m.offerTitle}</span>
                      <span className="font-mono text-emerald-300">{m.score}%</span>
                    </div>
                    <div className="text-[10px] text-slate-400">{m.reasons.join(' · ')} ({m.appliedRuleName})</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. TRUSTGRAPH EXPORT */}
      {subTab === 'trustgraph' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="text-[10px] text-slate-400">{isRtl ? 'العقد (الأعضاء)' : 'Nodes'}</div><div className="text-lg font-bold font-mono text-white">{trustPreview.nodeCount}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="text-[10px] text-slate-400">{isRtl ? 'الروابط الموثقة' : 'Verified Edges'}</div><div className="text-lg font-bold font-mono text-emerald-300">{trustPreview.edgeCount}</div></div>
            <button
              type="button"
              disabled={busy || !proEntitled}
              onClick={async () => {
                const res = await postAction('export_trustgraph', { format: 'json' }, isRtl ? 'تم تصدير TrustGraph بصيغة JSON!' : 'TrustGraph JSON exported!');
                if (res?.content) triggerDownload(res.filename, res.mimeType, res.content);
              }}
              className="rounded-xl border border-indigo-500/40 bg-indigo-950/40 hover:bg-indigo-900/40 disabled:opacity-40 p-3 flex items-center justify-center gap-1.5 font-bold text-indigo-200"
            >
              <Download className="h-4 w-4" /><span>JSON</span>
            </button>
            <button
              type="button"
              disabled={busy || !proEntitled}
              onClick={async () => {
                const res = await postAction('export_trustgraph', { format: 'csv' }, isRtl ? 'تم تصدير TrustGraph بصيغة CSV!' : 'TrustGraph CSV exported!');
                if (res?.content) triggerDownload(res.filename, res.mimeType, res.content);
              }}
              className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/40 disabled:opacity-40 p-3 flex items-center justify-center gap-1.5 font-bold text-emerald-200"
            >
              <Download className="h-4 w-4" /><span>CSV</span>
            </button>
          </div>
          {trustPreview.nodes.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-1.5 text-[11px]">
              {trustPreview.nodes.slice(0, 8).map((n) => (
                <div key={n.userId} className="flex items-center justify-between border-b border-slate-800/60 last:border-0 pb-1">
                  <span className="text-white font-semibold">{n.displayName}</span>
                  <span className="font-mono text-slate-400">score {n.trustScore} · {n.verifiedContributions} verified · {n.mutualExchanges} exchanges</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. DISPUTES SLA QUEUE */}
      {subTab === 'disputes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await postAction(
                'create_sla_case',
                { title: slaTitle, summary: slaSummary, severity: slaSeverity, slaHours },
                isRtl ? 'تم فتح حالة SLA جديدة.' : 'SLA dispute case opened.'
              );
              if (res) { setSlaTitle(''); setSlaSummary(''); }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 h-fit"
          >
            <h4 className="text-xs font-bold text-white">{isRtl ? 'تسجيل حالة نزاع SLA' : 'Log SLA Dispute Case'}</h4>
            <input required minLength={4} value={slaTitle} onChange={(e) => setSlaTitle(e.target.value)} placeholder={isRtl ? 'عنوان النزاع' : 'Dispute title'} className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white" />
            <textarea required minLength={6} rows={2} value={slaSummary} onChange={(e) => setSlaSummary(e.target.value)} placeholder={isRtl ? 'ملخص الحالة والأدلة...' : 'Summary & context...'} className="w-full rounded border border-slate-700 bg-slate-900 p-2 text-xs text-white" />
            <div className="grid grid-cols-2 gap-2">
              <select value={slaSeverity} onChange={(e) => setSlaSeverity(e.target.value as any)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white">
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <input type="number" min={1} max={720} value={slaHours} onChange={(e) => setSlaHours(Number(e.target.value))} placeholder="Hours" className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white" />
            </div>
            <button type="submit" disabled={busy || !proEntitled} className="w-full rounded bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 py-1.5 text-xs font-bold text-white">
              {isRtl ? 'إضافة إلى الصف' : 'Add to SLA Queue'}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-2">
            {disputeQueue.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 text-xs text-slate-400">{isRtl ? 'لا توجد نزاعات مفتوحة في صف SLA.' : 'No open disputes in the SLA queue.'}</div>
            ) : disputeQueue.map((item) => {
              const badgeClass =
                item.slaState === 'breached' ? 'border-rose-500/40 bg-rose-950/40 text-rose-300' :
                item.slaState === 'at_risk' ? 'border-amber-500/40 bg-amber-950/40 text-amber-300' :
                item.slaState === 'resolved' ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300' :
                'border-sky-500/40 bg-sky-950/40 text-sky-300';
              return (
                <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white">{item.title}</span>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono">
                      <span className="uppercase text-slate-400">{item.status}</span>
                      <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 uppercase ${badgeClass}`}>
                        <Clock className="h-3 w-3" />
                        <span>{item.slaState === 'resolved' ? 'resolved' : `${item.remainingHours}h (${item.slaState})`}</span>
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300">{item.summary}</p>
                  {item.resolutionNote && <div className="text-[10px] text-emerald-300">{isRtl ? 'ملاحظة الحل: ' : 'Resolution: '}{item.resolutionNote}</div>}
                  {item.status !== 'resolved' && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/70">
                      <input
                        value={slaNoteById[item.id] || ''}
                        onChange={(e) => setSlaNoteById((m) => ({ ...m, [item.id]: e.target.value }))}
                        placeholder={isRtl ? 'ملاحظة الإجراء/الحل (5 أحرف على الأقل للحل)...' : 'Action/resolution note (min 5 chars to resolve)...'}
                        className="flex-1 min-w-[150px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                      <button type="button" disabled={busy || !proEntitled} onClick={() => void postAction('update_sla_case', { itemId: item.id, status: 'investigating', resolutionNote: slaNoteById[item.id] }, 'Marked investigating.')} className="rounded border border-sky-500/40 px-2 py-1 text-[10px] text-sky-300">Investigate</button>
                      <button type="button" disabled={busy || !proEntitled} onClick={() => void postAction('update_sla_case', { itemId: item.id, status: 'escalated', resolutionNote: slaNoteById[item.id] }, 'Case escalated.')} className="rounded border border-amber-500/40 px-2 py-1 text-[10px] text-amber-300">Escalate</button>
                      <button type="button" disabled={busy || !proEntitled} onClick={() => void postAction('update_sla_case', { itemId: item.id, status: 'resolved', resolutionNote: slaNoteById[item.id] }, 'Case resolved.')} className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">Resolve</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. AUDIT COMPLIANCE EXPORT */}
      {subTab === 'audit' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            <input value={auditActionFilter} onChange={(e) => setAuditActionFilter(e.target.value)} placeholder={isRtl ? 'تصفية حسب الإجراء...' : 'Filter by action...'} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
            <input value={auditActorFilter} onChange={(e) => setAuditActorFilter(e.target.value)} placeholder={isRtl ? 'تصفية حسب actorId...' : 'Filter by actorId...'} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
            <input type="date" value={auditFromDate} onChange={(e) => setAuditFromDate(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
            <input type="date" value={auditToDate} onChange={(e) => setAuditToDate(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !proEntitled}
              onClick={async () => {
                const res = await postAction(
                  'export_audit_compliance',
                  { format: 'json', actionFilter: auditActionFilter, actorFilter: auditActorFilter, fromDate: auditFromDate, toDate: auditToDate },
                  isRtl ? 'تم تصدير سجل الامتثال بصيغة JSON مع SHA-256.' : 'Audit compliance JSON exported with SHA-256.'
                );
                if (res?.content) triggerDownload(res.filename, res.mimeType, res.content);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-2 text-xs font-bold text-white"
            >
              <Download className="h-3.5 w-3.5" /><span>{isRtl ? 'تصدير JSON (مع SHA-256)' : 'Export JSON (SHA-256)'}</span>
            </button>
            <button
              type="button"
              disabled={busy || !proEntitled}
              onClick={async () => {
                const res = await postAction(
                  'export_audit_compliance',
                  { format: 'csv', actionFilter: auditActionFilter, actorFilter: auditActorFilter, fromDate: auditFromDate, toDate: auditToDate },
                  isRtl ? 'تم تصدير سجل الامتثال بصيغة CSV مع SHA-256.' : 'Audit compliance CSV exported with SHA-256.'
                );
                if (res?.content) triggerDownload(res.filename, res.mimeType, res.content);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 hover:bg-emerald-900/40 disabled:opacity-40 px-4 py-2 text-xs font-bold text-emerald-200"
            >
              <Download className="h-3.5 w-3.5" /><span>{isRtl ? 'تصدير CSV (مع SHA-256)' : 'Export CSV (SHA-256)'}</span>
            </button>
          </div>
          {exportsList.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-1.5 text-[11px]">
              <div className="text-[10px] font-bold uppercase text-slate-400">{isRtl ? 'سجل التصديرات الأخيرة' : 'Recent Export Manifests'}</div>
              {exportsList.slice(0, 8).map((ex) => (
                <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/60 last:border-0 pb-1 font-mono text-[10px]">
                  <span className="text-slate-200">{ex.exportType} · {ex.format.toUpperCase()} · {ex.recordCount} rows</span>
                  <span className="text-slate-400">sha256:{ex.checksumSha256.slice(0, 12)}… · {ex.createdAt.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
