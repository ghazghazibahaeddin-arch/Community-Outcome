// Community OS — Authenticated Personal Value & Organic Growth API Route
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';
import { createSignedDeepLink } from '@/lib/services/deepLinkService';
import {
  addFeedbackResponse,
  buildMyNextMoves,
  cancelFocusSprint,
  closeRelayChallenge,
  completeFocusSprint,
  consentOutcomeForWeeklyStory,
  contributeToIdea,
  convertIdeaToProject,
  createFeedbackRequest,
  createIdeaEntry,
  createOpenProject,
  createOpenRoom,
  createOwnerIntegrationProposal,
  createRelayChallenge,
  createSkillExchangeListing,
  forkIdeaEntry,
  forkKnowledgeResource,
  forkOpenProject,
  forkRelayChallenge,
  getGrowthDashboardForUser,
  joinFocusSprint,
  joinRelayChallenge,
  manageFeedbackRequest,
  passRelayChallenge,
  pauseFocusSprint,
  promoteFeedbackResponseToContribution,
  promoteFeedbackResponseToProjectStep,
  promoteFeedbackResponseToTask,
  promoteProjectToChallenge,
  promoteProjectToPortfolio,
  promoteProofToPortfolio,
  promoteRelaySubmissionToSkillProof,
  promoteRoomToProject,
  proposeSkillExchange,
  remixAndPassRelayChallenge,
  remixRelayChallenge,
  replyFeedbackClarification,
  respondInOpenRoom,
  respondSkillExchangeMatch,
  resumeFocusSprint,
  reviewRelaySubmission,
  reviewSkillProof,
  savePersonalPreferences,
  startFocusSprint,
  submitRelayResult,
  submitSkillProof,
  trackRoomShareClick,
  updateIdeaStatus,
  updateOpenProject,
  updateOpenRoomStatus,
  voteInOpenRoom
} from '@/lib/services/growthEngineService';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  const budgetParam = Number(req.nextUrl.searchParams.get('timeBudget'));
  const dashboard = getGrowthDashboardForUser(authUser.id);
  if (budgetParam === 5 || budgetParam === 15 || budgetParam === 30) {
    dashboard.nextMoves = buildMyNextMoves(authUser.id, budgetParam);
  }
  return NextResponse.json({ success: true, data: dashboard });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const csrf = verifyCsrfProtection(req, env);
  if (!csrf.valid) {
    return NextResponse.json({ success: false, error: csrf.reason || 'CSRF check failed' }, { status: 403 });
  }
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }

  const parsed = await safeParseJsonBody<{ action?: string; payload?: any }>(req);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }
  const action = String(parsed.data.action || '');
  const payload = parsed.data.payload || {};

  let result: any = null;
  let status = 200;

  switch (action) {
    case 'save_personal_preferences': {
      result = savePersonalPreferences(authUser.id, payload);
      break;
    }
    case 'create_project': {
      const r = createOpenProject(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status || 400 });
      result = r.project;
      status = 201;
      break;
    }
    case 'update_project': {
      const r = updateOpenProject(authUser.id, String(payload.projectId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.project;
      break;
    }
    case 'fork_project': {
      const r = forkOpenProject(authUser.id, String(payload.projectId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.project;
      status = 201;
      break;
    }
    case 'promote_project_portfolio': {
      const r = promoteProjectToPortfolio(authUser.id, String(payload.projectId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'promote_project_challenge': {
      const r = promoteProjectToChallenge(authUser.id, String(payload.projectId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.challenge;
      status = 201;
      break;
    }
    case 'track_room_share': {
      result = trackRoomShareClick(String(payload.roomId || ''));
      break;
    }
    case 'create_room': {
      const r = createOpenRoom(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status || 400 });
      result = r.room;
      status = 201;
      break;
    }
    case 'vote_room': {
      const r = voteInOpenRoom(String(payload.roomId || ''), {
        optionId: String(payload.optionId || ''),
        userId: authUser.id,
        reason: payload.reason
      });
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.room;
      break;
    }
    case 'respond_room': {
      const r = respondInOpenRoom(String(payload.roomId || ''), {
        userId: authUser.id,
        body: payload.body,
        kind: payload.kind,
        resourceUrl: payload.resourceUrl
      });
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.room;
      break;
    }
    case 'update_room_status': {
      const r = updateOpenRoomStatus(authUser.id, String(payload.roomId || ''), payload.status);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.room;
      break;
    }
    case 'promote_room_project': {
      const r = promoteRoomToProject(authUser.id, String(payload.roomId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.project;
      status = 201;
      break;
    }
    case 'submit_skill_proof': {
      const r = submitSkillProof(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status || 400 });
      result = r.proof;
      status = 201;
      break;
    }
    case 'review_skill_proof': {
      const r = reviewSkillProof(authUser.id, String(payload.proofId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.proof;
      break;
    }
    case 'promote_proof_portfolio': {
      const r = promoteProofToPortfolio(authUser.id, String(payload.proofId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'create_exchange_listing': {
      const r = createSkillExchangeListing(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status || 400 });
      result = r.listing;
      status = 201;
      break;
    }
    case 'propose_exchange': {
      const r = proposeSkillExchange(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.match;
      status = 201;
      break;
    }
    case 'respond_exchange_match': {
      const r = respondSkillExchangeMatch(
        authUser.id,
        String(payload.matchId || ''),
        payload.decision,
        payload.outcome
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.match;
      break;
    }
    case 'create_relay_challenge': {
      const r = createRelayChallenge(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status || 400 });
      result = r.challenge;
      status = 201;
      break;
    }
    case 'join_relay_challenge': {
      const r = joinRelayChallenge(authUser.id, String(payload.challengeId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.challenge;
      break;
    }
    case 'submit_relay_result': {
      const r = submitRelayResult(authUser.id, String(payload.challengeId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r;
      break;
    }
    case 'fork_relay_challenge': {
      const r = forkRelayChallenge(authUser.id, String(payload.challengeId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.challenge;
      status = 201;
      break;
    }
    case 'remix_relay_challenge': {
      const r = remixRelayChallenge(authUser.id, String(payload.challengeId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.challenge;
      status = 201;
      break;
    }
    case 'remix_and_pass_relay': {
      const r = remixAndPassRelayChallenge(authUser.id, String(payload.challengeId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r;
      status = 201;
      break;
    }
    case 'promote_relay_submission_proof': {
      const r = promoteRelaySubmissionToSkillProof(
        authUser.id,
        String(payload.challengeId || ''),
        String(payload.submissionId || ''),
        { domain: payload.domain, isPublic: Boolean(payload.isPublic) }
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r;
      break;
    }
    case 'consent_outcome_weekly_story': {
      const r = consentOutcomeForWeeklyStory(
        authUser.id,
        String(payload.matchId || ''),
        Boolean(payload.consent)
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'pass_relay_challenge': {
      const r = passRelayChallenge(authUser.id, String(payload.challengeId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'close_relay_challenge': {
      const r = closeRelayChallenge(
        authUser.id,
        String(payload.challengeId || ''),
        payload.status === 'archived' ? 'archived' : payload.status === 'active' ? 'active' : 'closed'
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.challenge;
      break;
    }
    case 'review_relay_submission': {
      const r = reviewRelaySubmission(
        authUser.id,
        String(payload.challengeId || ''),
        String(payload.submissionId || ''),
        payload.decision,
        payload.note
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.challenge;
      break;
    }
    case 'create_feedback_request': {
      const r = createFeedbackRequest(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: 400 });
      result = r.request;
      status = 201;
      break;
    }
    case 'add_feedback_response': {
      const r = addFeedbackResponse(authUser.id, String(payload.requestId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.request;
      break;
    }
    case 'manage_feedback_request': {
      const r = manageFeedbackRequest(authUser.id, String(payload.requestId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.request;
      break;
    }
    case 'promote_feedback_project_step': {
      const r = promoteFeedbackResponseToProjectStep(
        authUser.id,
        String(payload.requestId || ''),
        String(payload.responseId || '')
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'promote_feedback_task': {
      const r = promoteFeedbackResponseToTask(
        authUser.id,
        String(payload.requestId || ''),
        String(payload.responseId || ''),
        String(payload.communityId || '')
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'promote_feedback_contribution': {
      const r = promoteFeedbackResponseToContribution(
        authUser.id,
        String(payload.requestId || ''),
        String(payload.responseId || ''),
        String(payload.communityId || '')
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r;
      break;
    }
    case 'create_deep_link': {
      const dl = createSignedDeepLink({
        purpose: payload.purpose,
        targetPath: String(payload.targetPath || ''),
        entityId: payload.entityId ? String(payload.entityId) : undefined,
        referrerUserId: authUser.id,
        ttlSeconds: Number.isFinite(Number(payload.ttlSeconds)) ? Number(payload.ttlSeconds) : undefined
      }, env);
      if (!dl.ok) return NextResponse.json({ success: false, error: dl.error }, { status: 400 });
      result = dl;
      status = 201;
      break;
    }
    case 'reply_feedback_clarification': {
      const r = replyFeedbackClarification(
        authUser.id,
        String(payload.requestId || ''),
        String(payload.responseId || ''),
        String(payload.text || '')
      );
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.request;
      break;
    }
    case 'create_idea': {
      const r = createIdeaEntry(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: 400 });
      result = r.idea;
      status = 201;
      break;
    }
    case 'contribute_idea': {
      const r = contributeToIdea(authUser.id, String(payload.ideaId || ''), payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.idea;
      break;
    }
    case 'fork_idea': {
      const r = forkIdeaEntry(authUser.id, String(payload.ideaId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.idea;
      status = 201;
      break;
    }
    case 'fork_resource': {
      const r = forkKnowledgeResource(authUser.id, String(payload.articleId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.idea;
      status = 201;
      break;
    }
    case 'convert_idea_project': {
      const r = convertIdeaToProject(authUser.id, String(payload.ideaId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
      result = r.project;
      status = 201;
      break;
    }
    case 'update_idea_status': {
      const r = updateIdeaStatus(authUser.id, String(payload.ideaId || ''), {
        status: payload.status,
        seekingCollaborators: typeof payload.seekingCollaborators === 'boolean' ? payload.seekingCollaborators : undefined
      });
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.idea;
      break;
    }
    case 'start_focus_sprint': {
      const r = startFocusSprint(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: 400 });
      result = r.sprint;
      status = 201;
      break;
    }
    case 'join_focus_sprint': {
      const r = joinFocusSprint(authUser.id, String(payload.sprintId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.sprint;
      break;
    }
    case 'pause_focus_sprint': {
      const r = pauseFocusSprint(authUser.id, String(payload.sprintId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.sprint;
      break;
    }
    case 'resume_focus_sprint': {
      const r = resumeFocusSprint(authUser.id, String(payload.sprintId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.sprint;
      break;
    }
    case 'cancel_focus_sprint': {
      const r = cancelFocusSprint(authUser.id, String(payload.sprintId || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.sprint;
      break;
    }
    case 'complete_focus_sprint': {
      const r = completeFocusSprint(authUser.id, String(payload.sprintId || ''), String(payload.summary || ''));
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
      result = r.sprint;
      break;
    }
    case 'create_owner_proposal': {
      const r = createOwnerIntegrationProposal(authUser.id, payload);
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: 400 });
      result = r.proposal;
      status = 201;
      break;
    }
    default:
      return NextResponse.json({ success: false, error: `Unknown growth action: ${action}` }, { status: 400 });
  }

  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    return NextResponse.json(
      { success: false, error: persistRes.error || 'Failed to persist growth action.' },
      { status: 503 }
    );
  }
  return NextResponse.json({ success: true, result }, { status });
}
