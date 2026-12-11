'use client';

import React, { useState, useEffect } from 'react';
import { translations } from '@/lib/i18n';
import { Contribution, MutualAttestation, Dispute, Community, User, Language, UserRole, PlanEntitlements } from '@/lib/types';
import { ShieldCheck, AlertOctagon, CheckCircle2, XCircle, ExternalLink, Plus, PenLine, Lock } from 'lucide-react';

interface TrustGraphSectionProps {
  contributions: Contribution[];
  attestations: MutualAttestation[];
  disputes: Dispute[];
  community: Community;
  currentUser: User;
  currentUserRole?: UserRole;
  users: User[];
  entitlements?: PlanEntitlements | null;
  lang: Language;
  onRefresh: () => void;
}

export const TrustGraphSection: React.FC<TrustGraphSectionProps> = ({
  contributions,
  attestations,
  disputes,
  community,
  currentUser,
  currentUserRole = 'member',
  users,
  entitlements,
  lang,
  onRefresh
}) => {
  const _t = translations[lang];
  const isRtl = lang === 'ar';
  const hasAdvancedTrustGraph = entitlements ? Boolean(entitlements.advancedTrustGraph) : true;
  const hasAdvancedShield = entitlements ? Boolean(entitlements.communityShieldAdvanced) : true;

  const [activeSubTab, setActiveSubTab] = useState<'contributions' | 'attestations' | 'disputes'>('contributions');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Review Drawer State
  const [reviewingContributionId, setReviewingContributionId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'verified' | 'revision_requested' | 'rejected' | 'disputed'>('verified');
  const [reviewReason, setReviewReason] = useState('');

  // Resubmit Revision State (Contributor)
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);
  const [resubmitUrl, setResubmitUrl] = useState('');
  const [resubmitDesc, setResubmitDesc] = useState('');

  // Mutual Attestation Form & Counter-Sign State (MOD-3)
  const defaultCounterparty = users.find((u) => u.id !== currentUser.id)?.id || '';
  const [isCreatingAttestation, setIsCreatingAttestation] = useState(false);
  const [attObjective, setAttObjective] = useState('');
  const [attPartyTwoId, setAttPartyTwoId] = useState(defaultCounterparty);
  const [attStatement, setAttStatement] = useState('');
  const [attEvidenceUrls, setAttEvidenceUrls] = useState('');
  const [signingAttId, setSigningAttId] = useState<string | null>(null);
  const [counterStatement, setCounterStatement] = useState('');

  // File Dispute & Appeal State
  const [isFilingDispute, setIsFilingDispute] = useState(false);
  const [disputeContribId, setDisputeContribId] = useState(contributions[0]?.id || '');
  const [disputeReason, setDisputeReason] = useState('');
  const [appealingDisputeId, setAppealingDisputeId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDisputeContribId((prev) =>
        prev && contributions.some((c) => c.id === prev) ? prev : (contributions[0]?.id || '')
      );
      setReviewingContributionId(null);
      setFeedback(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [community.id, contributions]);

  const effectiveDisputeContribId =
    disputeContribId && contributions.some((c) => c.id === disputeContribId)
      ? disputeContribId
      : (contributions[0]?.id || '');

  const canReview =
    ['platform_admin', 'community_owner', 'admin', 'reviewer'].includes(currentUserRole) ||
    currentUser.id === community.ownerId ||
    currentUser.platformRole === 'platform_admin';

  const canSignAsModerator =
    ['platform_admin', 'community_owner', 'admin', 'moderator'].includes(currentUserRole) ||
    currentUser.id === community.ownerId ||
    currentUser.platformRole === 'platform_admin';

  const getUserName = (id: string) => users.find((u) => u.id === id)?.name || id;

  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingContributionId || !reviewReason.trim() || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'review_contribution',
          payload: {
            contributionId: reviewingContributionId,
            reviewerId: currentUser.id,
            decision: reviewDecision,
            reason: reviewReason
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر إرسال قرار المراجعة.' : 'Failed to submit review decision.') });
        return;
      }
      setReviewingContributionId(null);
      setReviewReason('');
      setFeedback({
        type: 'success',
        text: isRtl ? `تم تحديث حالة المساهمة إلى "${reviewDecision}".` : `Contribution marked as "${reviewDecision}". Contributor notified.`
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error submitting review.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResubmitRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmittingId || !resubmitUrl.trim() || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'resubmit_contribution',
          payload: {
            contributionId: resubmittingId,
            evidenceUrl: resubmitUrl.trim(),
            description: resubmitDesc.trim()
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر إعادة إرسال المساهمة.' : 'Failed to resubmit revised contribution.') });
        return;
      }
      setResubmittingId(null);
      setResubmitUrl('');
      setResubmitDesc('');
      setFeedback({
        type: 'success',
        text: isRtl ? 'تمت إعادة إرسال المساهمة بالأدلة المحدثة للمراجعة.' : 'Contribution resubmitted with updated evidence for peer review.'
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error resubmitting contribution.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAttestation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attObjective.trim() || !attStatement.trim() || !attPartyTwoId || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'create_attestation',
          payload: {
            communityId: community.id,
            relatedObjective: attObjective.trim(),
            partyTwoId: attPartyTwoId,
            partyOneStatement: attStatement.trim(),
            evidenceLinks: attEvidenceUrls
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر إنشاء طلب الشهادة المتبادلة.' : 'Failed to initiate mutual attestation.') });
        return;
      }
      setIsCreatingAttestation(false);
      setAttObjective('');
      setAttStatement('');
      setAttEvidenceUrls('');
      setFeedback({
        type: 'success',
        text: isRtl ? 'تم توثيق طرفك الأول وإرسال إشعار للطرف الثاني للتوقيع.' : 'Mutual attestation initiated. Counterparty notified to co-sign.'
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error creating attestation.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmAttestation = async (attestationId: string, decision: 'agree' | 'dispute') => {
    if (isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'confirm_attestation',
          payload: {
            attestationId,
            decision,
            statement:
              counterStatement.trim() ||
              (decision === 'agree'
                ? isRtl
                  ? 'تم التحقق والتأكيد المتبادل على المخرج.'
                  : 'Confirmed outcome delivery and verified accuracy.'
                : isRtl
                ? 'تم الاعتراض لعدم اكتمال المخرجات المتفق عليها.'
                : 'Disputed due to incomplete deliverables.')
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر تسجيل التوقيع.' : 'Failed to record signature.') });
        return;
      }
      setSigningAttId(null);
      setCounterStatement('');
      setFeedback({
        type: 'success',
        text:
          decision === 'agree'
            ? isRtl
              ? 'تم التوقيع والتأكيد المتبادل بنجاح!'
              : 'Mutual attestation signed cleanly!'
            : isRtl
            ? 'تم تسجيل اعتراضك على الشهادة.'
            : 'Attestation marked as disputed.'
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error signing attestation.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveDisputeContribId || !disputeReason.trim() || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'file_dispute',
          payload: {
            communityId: community.id,
            contributionId: effectiveDisputeContribId,
            filedById: currentUser.id,
            reason: disputeReason,
            evidenceLinks: []
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر تقديم النزاع.' : 'Failed to file Community Shield dispute.') });
        return;
      }
      setIsFilingDispute(false);
      setDisputeReason('');
      setFeedback({ type: 'success', text: isRtl ? 'تم رفع النزاع إلى درع المجتمع بنجاح.' : 'Formal Community Shield dispute submitted cleanly.' });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error filing dispute.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAppealDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealingDisputeId || !appealReason.trim() || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'appeal_dispute',
          payload: {
            disputeId: appealingDisputeId,
            appealNotes: appealReason.trim()
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isRtl ? 'تعذر إرسال الاستئناف.' : 'Failed to submit dispute appeal.') });
        return;
      }
      setAppealingDisputeId(null);
      setAppealReason('');
      setFeedback({
        type: 'success',
        text: isRtl ? 'تم رفع استئناف النزاع إلى مجلس المراجعة بنجاح.' : 'Dispute appeal submitted to Community Shield.'
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error appealing dispute.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white px-1">
            ✕
          </button>
        </div>
      )}

      {/* Subnav */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveSubTab('contributions')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'contributions' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? `سجل المساهمات (${contributions.length})` : `Contribution Ledger (${contributions.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('attestations')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'attestations' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? `الشهادات المتبادلة TrustGraph (${attestations.length})` : `TrustGraph Attestations (${attestations.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('disputes')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'disputes' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? `درع المجتمع والنزاعات (${disputes.length})` : `Community Shield (${disputes.length})`}
          </button>
        </div>

        {activeSubTab === 'attestations' && (
          <button
            type="button"
            disabled={!hasAdvancedTrustGraph}
            onClick={() => hasAdvancedTrustGraph && setIsCreatingAttestation(true)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shrink-0 ${
              hasAdvancedTrustGraph
                ? 'bg-indigo-600 hover:bg-indigo-500'
                : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
            }`}
          >
            {hasAdvancedTrustGraph ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5 text-amber-400" />}
            <span>{isRtl ? 'طلب شهادة متبادلة (Pro)' : hasAdvancedTrustGraph ? 'New Mutual Attestation' : 'New Mutual Attestation (Pro)'}</span>
          </button>
        )}

        {activeSubTab === 'disputes' && contributions.length > 0 && (
          <button
            type="button"
            onClick={() => setIsFilingDispute(true)}
            className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 shrink-0"
          >
            <AlertOctagon className="h-3.5 w-3.5" />
            <span>{isRtl ? 'تصعيد نزاع رسمي' : 'Escalate Dispute'}</span>
          </button>
        )}
      </div>

      {/* SubTab 1: Contribution Ledger */}
      {activeSubTab === 'contributions' && (
        <div className="space-y-4">
          {reviewingContributionId && (
            <form onSubmit={handleReview} className="rounded-xl border border-indigo-600/60 bg-indigo-950/20 p-5 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-indigo-400" />
                <span>{isRtl ? 'تدقيق واعتماد المساهمة' : 'Auditing Contribution Review & Verification'}</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">{isRtl ? 'القرار' : 'Decision'}</label>
                  <select
                    value={reviewDecision}
                    onChange={(e) => setReviewDecision(e.target.value as any)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white capitalize"
                  >
                    <option value="verified">{isRtl ? 'معتمد (موثق)' : 'Verified (Approved with dual signoff)'}</option>
                    <option value="revision_requested">{isRtl ? 'طلب تعديل / أدلة إضافية' : 'Request Revision (More evidence needed)'}</option>
                    <option value="rejected">{isRtl ? 'مرفوض (أدلة غير كافية)' : 'Rejected (Insufficient evidence)'}</option>
                    <option value="disputed">{isRtl ? 'متنازع عليه' : 'Disputed (Contested claims)'}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">{isRtl ? 'هوية المراجع' : 'Reviewer Identity'}</label>
                  <input
                    type="text"
                    disabled
                    value={`${currentUser.name} (${currentUser.id})`}
                    className="w-full rounded-md border border-slate-700 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'سبب وقرار التدقيق الإلزامي' : 'Mandatory Audit Rationale'} <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder={isRtl ? 'اشرح الدليل الذي تم فحصه...' : 'Detail the evidence verified, git commit or deliverables inspected...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingContributionId(null)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isSubmitting ? (isRtl ? 'جاري الحفظ...' : 'Submitting...') : (isRtl ? 'تأكيد قرار المراجعة' : 'Confirm Official Review Decision')}
                </button>
              </div>
            </form>
          )}

          {contributions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد مساهمات مسجلة في هذا المجتمع بعد.' : 'No contributions submitted in this community yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {contributions.map((cnt) => {
                const member = users.find((u) => u.id === cnt.memberId);
                const cat = community.contributionCategories.find((c) => c.id === cnt.categoryId);
                return (
                  <div key={cnt.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">{cnt.title}</h3>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                          <span>{isRtl ? 'بواسطة' : 'By'} {member?.name || cnt.memberId}</span>
                          <span>·</span>
                          <span>{cat?.name || cnt.categoryId}</span>
                          <span>·</span>
                          <span className="font-mono text-[11px]">{new Date(cnt.submissionDate).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-mono capitalize px-2.5 py-0.5 rounded ${
                          cnt.reviewStatus === 'verified'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/40'
                            : cnt.reviewStatus === 'disputed'
                            ? 'bg-rose-950 text-rose-300 border border-rose-800/40'
                            : 'bg-amber-950 text-amber-300 border border-amber-800/40'
                        }`}
                      >
                        {cnt.reviewStatus}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{cnt.description}</p>

                    {cnt.evidence.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs bg-slate-800/30 p-2.5 rounded-lg border border-slate-800">
                        <span className="text-slate-400 font-medium">
                          {isRtl ? 'الأدلة المرفقة:' : 'Attached Evidence:'}
                        </span>
                        {cnt.evidence.map((evi) => (
                          <a
                            key={evi.id}
                            href={evi.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>{evi.description || evi.url}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    {cnt.decisionReason && (
                      <div className="text-xs text-slate-400 border-s-2 border-indigo-500 ps-3 py-0.5 italic">
                        {isRtl ? `قرار المراجع (${cnt.reviewerId}):` : `Review Decision (${cnt.reviewerId}):`} &quot;{cnt.decisionReason}&quot;
                      </div>
                    )}

                    {resubmittingId === cnt.id && (
                      <form onSubmit={handleResubmitRevision} className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3.5 space-y-2.5">
                        <div className="text-xs font-semibold text-amber-200">
                          {isRtl ? 'إعادة إرسال المساهمة بالأدلة المعدّلة' : 'Resubmit with Updated Evidence'}
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-300 block mb-1">
                            {isRtl ? 'رابط الدليل المحدث' : 'Revised Evidence URL'} <span className="text-rose-400">*</span>
                          </label>
                          <input
                            type="url"
                            required
                            value={resubmitUrl}
                            onChange={(e) => setResubmitUrl(e.target.value)}
                            placeholder="https://github.com/..."
                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-300 block mb-1">
                            {isRtl ? 'ملاحظات التعديل' : 'Revision Notes'}
                          </label>
                          <textarea
                            rows={2}
                            value={resubmitDesc}
                            onChange={(e) => setResubmitDesc(e.target.value)}
                            placeholder={isRtl ? 'صف التعديلات والأدلة الجديدة...' : 'Describe what was updated...'}
                            className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-white"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setResubmittingId(null)}
                            className="px-2.5 py-1 text-xs text-slate-400 hover:text-white"
                          >
                            {isRtl ? 'إلغاء' : 'Cancel'}
                          </button>
                          <button
                            type="submit"
                            disabled={isSubmitting}
                            className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                          >
                            {isSubmitting ? '...' : (isRtl ? 'إعادة الإرسال للمراجعة' : 'Resubmit for Review')}
                          </button>
                        </div>
                      </form>
                    )}

                    {(cnt.reviewStatus === 'pending' || cnt.reviewStatus === 'disputed' || (cnt.reviewStatus === 'revision_requested' && cnt.memberId === currentUser.id)) && (
                      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
                        {cnt.reviewStatus === 'revision_requested' && cnt.memberId === currentUser.id && resubmittingId !== cnt.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setResubmittingId(cnt.id);
                              setResubmitUrl(cnt.evidence?.[0]?.url || '');
                              setResubmitDesc(cnt.description || '');
                            }}
                            className="flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                          >
                            <span>{isRtl ? 'تعديل وإعادة إرسال' : 'Update & Resubmit Revision'}</span>
                          </button>
                        )}
                        {(cnt.reviewStatus === 'pending' || cnt.reviewStatus === 'disputed') && (
                          canReview ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingContributionId(cnt.id);
                                setReviewReason('');
                              }}
                              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>{isRtl ? 'مراجعة واعتماد' : 'Perform Review & Signoff'}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-mono text-slate-400">
                              {isRtl ? 'بانتظار مراجعة المشرف / المالك' : 'Awaiting reviewer / owner verification'}
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SubTab 2: Mutual Attestation (MOD-3) */}
      {activeSubTab === 'attestations' && (
        <div className="space-y-4">
          {!hasAdvancedTrustGraph && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 flex items-start gap-3 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {isRtl ? 'الشهادات المتبادلة (TrustGraph Pro) تتطلب باقة Community Pro' : 'TrustGraph Mutual Attestations Require Community Pro'}
                </div>
                <p className="text-amber-200/80">
                  {isRtl
                    ? 'سجل المساهمات ومراجعة الأدلة متاحة في الخطة المجانية، بينما تتطلب شهادات التوقيع المتبادل ترقية المالك إلى Pro.'
                    : 'Core Contribution Ledger and evidence verification remain active on Free. Dual-party Mutual Attestations are unlocked when the community owner upgrades to Community Pro.'}
                </p>
              </div>
            </div>
          )}
          <p className="text-xs text-slate-400">
            {isRtl
              ? 'يتطلب نظام الثقة المتبادلة (MOD-3) توقيعاً صريحاً من المنفّذ والمستفيد معاً. لا يُعتبر الصمت أبداً بمثابة موافقة.'
              : 'MOD-3 requires explicit mutual confirmation from both the delivery party and the receiving party. Silence is never treated as consent.'}
          </p>

          {isCreatingAttestation && (
            <form onSubmit={handleCreateAttestation} className="rounded-xl border border-indigo-600/50 bg-indigo-950/20 p-5 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <PenLine className="h-4 w-4 text-indigo-400" />
                <span>{isRtl ? 'إنشاء شهادة ثقة متبادلة جديدة' : 'Initiate Mutual Attestation Record'}</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'الموضوع / المخرج الموثّق' : 'Related Objective / Deliverable'} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={attObjective}
                    onChange={(e) => setAttObjective(e.target.value)}
                    placeholder={isRtl ? 'مثال: تسليم تصميم الواجهة الرئيسية' : 'e.g. Delivered OAuth security patch'}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'الطرف الثاني (المستفيد / الشاهد)' : 'Counterparty Member'} <span className="text-rose-400">*</span>
                  </label>
                  <select
                    required
                    value={attPartyTwoId}
                    onChange={(e) => setAttPartyTwoId(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="">{isRtl ? 'اختر عضواً...' : 'Select member...'}</option>
                    {users
                      .filter((u) => u.id !== currentUser.id)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'إفادتك وتأكيدك الأولي' : 'Your Attestation Statement'} <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={attStatement}
                  onChange={(e) => setAttStatement(e.target.value)}
                  placeholder={isRtl ? 'أكد ما تم إنجازه بالتفصيل...' : 'Describe exactly what was delivered and agreed...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'روابط الأدلة (اختياري، مفصولة بفاصلة)' : 'Evidence Links (optional, comma-separated)'}
                </label>
                <input
                  type="text"
                  value={attEvidenceUrls}
                  onChange={(e) => setAttEvidenceUrls(e.target.value)}
                  placeholder="https://github.com/..."
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingAttestation(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isSubmitting ? '...' : (isRtl ? 'توقيع وإرسال للطرف الثاني' : 'Sign & Send to Counterparty')}
                </button>
              </div>
            </form>
          )}

          {attestations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد شهادات ثقة متبادلة مسجلة بعد.' : 'No mutual attestations logged yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {attestations.map((att) => {
                const canSignNow =
                  att.status === 'pending' &&
                  ((currentUser.id === att.partyTwoId && !att.partyTwoConfirmed) ||
                    (currentUser.id === att.partyOneId && !att.partyOneConfirmed) ||
                    canSignAsModerator);
                return (
                  <div key={att.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                        {att.relatedObjective}
                      </h4>
                      <span
                        className={`text-xs font-mono px-2 py-0.5 rounded ${
                          att.status === 'agreed'
                            ? 'text-emerald-300 bg-emerald-950/60'
                            : att.status === 'disputed'
                            ? 'text-rose-300 bg-rose-950/60'
                            : 'text-amber-300 bg-amber-950/60'
                        }`}
                      >
                        {isRtl ? `حالة التوافق: ${att.status}` : `Consensus: ${att.status}`}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Party 1 */}
                      <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between font-semibold text-slate-200">
                          <span>
                            {getUserName(att.partyOneId)} ({isRtl ? 'المنفّذ' : 'Executor'})
                          </span>
                          {att.partyOneConfirmed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </div>
                        <p className="text-slate-400 italic">
                          &quot;{att.partyOneStatement || (isRtl ? 'بانتظار الإفادَة' : 'Awaiting statement')}&quot;
                        </p>
                      </div>

                      {/* Party 2 */}
                      <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between font-semibold text-slate-200">
                          <span>
                            {getUserName(att.partyTwoId)} ({isRtl ? 'المستفيد' : 'Beneficiary'})
                          </span>
                          {att.partyTwoConfirmed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </div>
                        <p className="text-slate-400 italic">
                          &quot;{att.partyTwoStatement || (isRtl ? 'بانتظار التوقيع المقابل' : 'Awaiting counter-signature')}&quot;
                        </p>
                      </div>
                    </div>

                    {att.evidenceLinks && att.evidenceLinks.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {att.evidenceLinks.map((url, idx) => (
                          <a
                            key={idx}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300 underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>{url}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    {signingAttId === att.id && (
                      <div className="rounded-lg border border-indigo-500/40 bg-slate-950/80 p-3 space-y-2">
                        <label className="block text-[11px] text-slate-300">
                          {isRtl ? 'بيان التأكيد أو الاعتراض' : 'Confirmation / Dispute Statement'}
                        </label>
                        <textarea
                          rows={2}
                          value={counterStatement}
                          onChange={(e) => setCounterStatement(e.target.value)}
                          placeholder={isRtl ? 'أضف ملاحظة توثيقية...' : 'Add your verification statement...'}
                          className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSigningAttId(null)}
                            className="px-2.5 py-1 text-xs text-slate-400 hover:text-white"
                          >
                            {isRtl ? 'إلغاء' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleConfirmAttestation(att.id, 'dispute')}
                            className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            {isRtl ? 'اعتراض' : 'Dispute'}
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleConfirmAttestation(att.id, 'agree')}
                            className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            {isRtl ? 'توقيع واعتماد' : 'Confirm & Sign'}
                          </button>
                        </div>
                      </div>
                    )}

                    {canSignNow && signingAttId !== att.id && (
                      <div className="flex justify-end pt-2 border-t border-slate-800">
                        <button
                          type="button"
                          disabled={!hasAdvancedTrustGraph}
                          onClick={() => {
                            if (!hasAdvancedTrustGraph) return;
                            setSigningAttId(att.id);
                            setCounterStatement('');
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white ${
                            hasAdvancedTrustGraph
                              ? 'bg-emerald-600 hover:bg-emerald-500'
                              : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                          }`}
                        >
                          {hasAdvancedTrustGraph ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5 text-amber-400" />}
                          <span>
                            {hasAdvancedTrustGraph
                              ? isRtl
                                ? 'توقيع الشهادة المتبادلة'
                                : 'Counter-Sign Attestation'
                              : isRtl
                                ? 'التوقيع يتطلب باقة Pro'
                                : 'Counter-Sign Requires Pro'}
                          </span>
                        </button>
                      </div>
                    )}

                    {att.resolutionNotes && (
                      <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                        {att.resolutionNotes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Community Shield (Disputes & Appeals) */}
      {activeSubTab === 'disputes' && (
        <div className="space-y-4">
          {!hasAdvancedShield && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {isRtl
                  ? 'بلاغات الأمان الأساسية ورفع النزاعات متاحة مجاناً دائماً. التصعيد الرسمي للاستئناف ومحكمة درع المجتمع يتطلب باقة Community Pro.'
                  : 'Essential member safety reports and core moderation remain enabled on Free. Formal appeal escalations and Community Shield tribunal rulings require Community Pro.'}
              </span>
            </div>
          )}
          <p className="text-xs text-slate-400">
            {isRtl
              ? 'يوفر درع المجتمع مركز فض نزاعات شفاف مع سجل تدقيق غير قابل للتلاعب. لا يمكن للمشرفين مسح السجلات الموثقة بصمت.'
              : 'Community Shield provides a transparent dispute resolution center with immutable audit trails. Administrators cannot silently erase verified history.'}
          </p>

          {isFilingDispute && (
            <form onSubmit={handleFileDispute} className="rounded-xl border border-rose-800/60 bg-rose-950/20 p-5 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 text-rose-400" />
                <span>{isRtl ? 'رفع اعتراض رسمي عبر درع المجتمع' : 'File Formal Community Shield Disagreement'}</span>
              </h4>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'اختر المساهمة محل النزاع' : 'Select Disputed Contribution'}
                </label>
                <select
                  value={effectiveDisputeContribId}
                  onChange={(e) => setDisputeContribId(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  {contributions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'السبب والملاحظات المتنازع عليها' : 'Reason & Contested Deliverables'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  placeholder={isRtl ? 'اشرح سبب عدم مطابقة المخرج لمعايير القبول...' : 'Explain why the deliverable does not match the acceptance criteria...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFilingDispute(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {isRtl ? 'إرسال النزاع للدرع' : 'Submit Dispute to Shield'}
                </button>
              </div>
            </form>
          )}

          {disputes.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد نزاعات نشطة. جميع نتائج المجتمع في وضع سليم.' : 'Zero active disputes. All community outcomes in good standing.'}
            </div>
          ) : (
            <div className="space-y-3">
              {disputes.map((d) => (
                <div key={d.id} className="rounded-xl border border-rose-900/40 bg-rose-950/10 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">
                      {isRtl ? `نزاع حول المساهمة ${d.contributionId}` : `Dispute on Contribution ${d.contributionId}`}
                    </span>
                    <span className="text-[11px] font-mono capitalize text-rose-300 bg-rose-950/60 px-2 py-0.5 rounded">
                      {d.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{d.reason}</p>
                  {d.resolutionNotes && (
                    <div className="rounded-lg border border-emerald-800/40 bg-emerald-950/20 p-2.5 text-xs text-emerald-200">
                      <strong>{isRtl ? 'القرار:' : 'Resolution:'}</strong> {d.resolutionNotes}
                    </div>
                  )}
                  {appealingDisputeId === d.id && (
                    <form onSubmit={handleAppealDispute} className="rounded-lg border border-amber-500/40 bg-slate-950/80 p-3 space-y-2">
                      <label className="text-[11px] text-slate-300 block">
                        {isRtl ? 'سبب الاستئناف' : 'Appeal Justification'} <span className="text-rose-400">*</span>
                      </label>
                      <textarea
                        required
                        rows={2}
                        value={appealReason}
                        onChange={(e) => setAppealReason(e.target.value)}
                        placeholder={isRtl ? 'اشرح سبب طلب إعادة النظر...' : 'Explain why this ruling or dispute requires escalation...'}
                        className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setAppealingDisputeId(null)} className="px-2.5 py-1 text-xs text-slate-400 hover:text-white">
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                        >
                          {isSubmitting ? '...' : (isRtl ? 'إرسال الاستئناف' : 'Submit Appeal')}
                        </button>
                      </div>
                    </form>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[11px] text-slate-400">
                    <span>
                      {isRtl
                        ? `مرفوع بواسطة ${getUserName(d.filedById)} بتاريخ ${new Date(d.createdAt).toLocaleDateString()}`
                        : `Filed by ${getUserName(d.filedById)} on ${new Date(d.createdAt).toLocaleDateString()}`}
                    </span>
                    {d.status !== 'appealed' && appealingDisputeId !== d.id && (
                      <button
                        type="button"
                        disabled={!hasAdvancedShield}
                        onClick={() => {
                          if (!hasAdvancedShield) return;
                          setAppealingDisputeId(d.id);
                          setAppealReason('');
                        }}
                        className={`rounded-md border px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 ${
                          hasAdvancedShield
                            ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 bg-slate-900 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {!hasAdvancedShield && <Lock className="h-3 w-3 text-amber-400" />}
                        <span>{hasAdvancedShield ? (isRtl ? 'استئناف القرار' : 'Appeal Dispute') : (isRtl ? 'الاستئناف (Pro)' : 'Appeal (Pro)')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
