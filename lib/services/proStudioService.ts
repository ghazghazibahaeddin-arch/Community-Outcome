// Community Outcome — Pro Studio End-to-End Service
// Implements the 4 Pro Studio operational workflows with real persistence, RBAC,
// Pro/Trial entitlement gating, privacy redaction, SHA-256 export manifests, and audit trails:
// 1. Requests & Matching Builder
// 2. TrustGraph Export (JSON / CSV)
// 3. Disputes SLA Queue
// 4. Audit Compliance Export (JSON / CSV)

import crypto from 'crypto';
import { getDatabase, isMembershipActive, saveDatabase } from '@/lib/db/store';
import { getCommunitySubscription, isSubscriptionProEffective } from '@/lib/services/subscriptionService';
import { getActiveWorkspaceProTrial } from '@/lib/services/walletAndTrialsService';
import { getUserRoleInCommunity } from '@/lib/services/auth';

export type ProStudioRole = 'owner' | 'admin' | 'moderator' | 'platform_admin' | 'member' | 'guest';

export interface ProMatchingRule {
  id: string;
  communityId: string;
  name: string;
  minScore: number;
  requiredTags: string[];
  preferredHelpTypes: string[];
  autoPrioritizeUrgent: boolean;
  maxSuggestions: number;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProDisputeSlaItem {
  id: string;
  communityId: string;
  sourceType: 'contribution_dispute' | 'exchange_dispute' | 'manual';
  sourceId: string;
  title: string;
  summary: string;
  severity: 'normal' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'escalated' | 'resolved';
  slaHours: number;
  dueAt: string;
  assignedReviewerId?: string;
  resolutionNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  history: Array<{ timestamp: string; actorId: string; action: string; note?: string }>;
}

export interface ProExportRecord {
  id: string;
  communityId: string;
  exportType: 'trustgraph' | 'audit_compliance';
  format: 'json' | 'csv';
  recordCount: number;
  checksumSha256: string;
  filters?: Record<string, string>;
  createdBy: string;
  createdAt: string;
}

export interface MatchingCandidatePair {
  requestId: string;
  requestTitle: string;
  offerId: string;
  offerTitle: string;
  offerSource: 'community_offer' | 'skill_exchange';
  score: number;
  reasons: string[];
  urgent: boolean;
  appliedRuleId: string;
  appliedRuleName: string;
}

export interface TrustGraphNode {
  userId: string;
  displayName: string;
  verifiedContributions: number;
  mutualExchanges: number;
  attestations: number;
  trustScore: number;
}

export interface TrustGraphEdge {
  fromUserId: string;
  toUserId: string;
  kind: 'verified_contribution' | 'mutual_exchange' | 'mutual_attestation';
  weight: number;
  sourceId: string;
  occurredAt: string;
}

const REDACTED_KEY_PATTERN = /(password|secret|token|apikey|api_key|hash|email|phone|cookie|authorization|session)/i;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function cleanStr(raw: unknown, max = 200): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanTags(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  return Array.from(new Set(arr.map((x) => cleanStr(x, 40).toLowerCase()).filter(Boolean))).slice(0, 12);
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function redactText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/\b(sk|pk|whsec|tok|cos)_[A-Za-z0-9_-]{8,}\b/g, '[redacted-secret]');
}

function ensureProArrays() {
  const db = getDatabase();
  if (!db.proMatchingRules) db.proMatchingRules = [];
  if (!db.proDisputeSlaItems) db.proDisputeSlaItems = [];
  if (!db.proExports) db.proExports = [];
  return db;
}

function appendAudit(communityId: string, actorId: string, action: string, details: string) {
  const db = ensureProArrays();
  db.auditLogs.unshift({
    id: makeId('aud'),
    communityId,
    actorId,
    action: cleanStr(action, 80),
    details: redactText(cleanStr(details, 400)),
    timestamp: new Date().toISOString()
  });
}

export function getProStudioAccess(userId: string, communityId: string, isPlatformAdmin = false) {
  const db = ensureProArrays();
  const community = db.communities.find((c) => c.id === communityId);
  if (!community) {
    return { ok: false as const, status: 404, error: 'Community not found.' };
  }
  const role: ProStudioRole = isPlatformAdmin
    ? 'platform_admin'
    : (community.ownerId === userId ? 'owner' : (getUserRoleInCommunity(userId, communityId) as ProStudioRole));
  const isStaff = role === 'owner' || role === 'admin' || role === 'moderator' || role === 'platform_admin';
  if (!isStaff) {
    return { ok: false as const, status: 403, error: 'Forbidden: community owner, admin, or moderator role required.' };
  }
  const sub = getCommunitySubscription(communityId);
  const proSubActive = isSubscriptionProEffective(sub);
  const proTrial = getActiveWorkspaceProTrial(communityId);
  const proEntitled = isPlatformAdmin || proSubActive || Boolean(proTrial);
  const entitlementSource: 'platform_admin' | 'pro_subscription' | 'pro_trial' | 'free' = isPlatformAdmin
    ? 'platform_admin'
    : proSubActive
      ? 'pro_subscription'
      : proTrial
        ? 'pro_trial'
        : 'free';
  return { ok: true as const, community, role, proEntitled, entitlementSource, proTrial };
}

function requireProEntitlement(access: ReturnType<typeof getProStudioAccess>) {
  if (!access.ok) return access;
  if (!access.proEntitled) {
    return {
      ok: false as const,
      status: 403,
      code: 'pro_required',
      error: 'Community Pro subscription or active Pro Studio Trial is required to execute this action.'
    };
  }
  return access;
}

// ---------------------------------------------------------------------------
// 1. REQUESTS & MATCHING BUILDER
// ---------------------------------------------------------------------------
export function listMatchingRules(communityId: string): ProMatchingRule[] {
  const db = ensureProArrays();
  return db.proMatchingRules!.filter((r) => r.communityId === communityId);
}

export function saveMatchingRule(
  actorId: string,
  communityId: string,
  input: {
    id?: string;
    name: string;
    minScore?: number;
    requiredTags?: string[] | string;
    preferredHelpTypes?: string[] | string;
    autoPrioritizeUrgent?: boolean;
    maxSuggestions?: number;
    active?: boolean;
  },
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const name = cleanStr(input.name, 90);
  if (name.length < 3) {
    return { ok: false as const, status: 400, error: 'Rule name must be at least 3 characters.' };
  }
  const db = ensureProArrays();
  const minScore = Math.max(10, Math.min(100, Math.round(Number(input.minScore ?? 40))));
  const maxSuggestions = Math.max(1, Math.min(50, Math.round(Number(input.maxSuggestions ?? 10))));
  const requiredTags = cleanTags(input.requiredTags);
  const preferredHelpTypes = cleanTags(input.preferredHelpTypes);
  const now = new Date().toISOString();

  if (input.id) {
    const existing = db.proMatchingRules!.find((r) => r.id === input.id && r.communityId === communityId);
    if (!existing) return { ok: false as const, status: 404, error: 'Matching rule not found.' };
    existing.name = name;
    existing.minScore = minScore;
    existing.requiredTags = requiredTags;
    existing.preferredHelpTypes = preferredHelpTypes;
    existing.autoPrioritizeUrgent = Boolean(input.autoPrioritizeUrgent);
    existing.maxSuggestions = maxSuggestions;
    if (typeof input.active === 'boolean') existing.active = input.active;
    existing.updatedAt = now;
    appendAudit(communityId, actorId, 'pro_matching_rule_updated', `Updated matching rule "${name}" (minScore=${minScore}).`);
    saveDatabase(db);
    return { ok: true as const, rule: existing };
  }

  const communityRules = db.proMatchingRules!.filter((r) => r.communityId === communityId);
  if (communityRules.length >= 25) {
    return { ok: false as const, status: 400, error: 'Maximum of 25 matching rules per workspace reached.' };
  }
  const rule: ProMatchingRule = {
    id: makeId('mrule'),
    communityId,
    name,
    minScore,
    requiredTags,
    preferredHelpTypes,
    autoPrioritizeUrgent: Boolean(input.autoPrioritizeUrgent),
    maxSuggestions,
    active: input.active !== false,
    createdBy: actorId,
    createdAt: now,
    updatedAt: now
  };
  db.proMatchingRules!.unshift(rule);
  appendAudit(communityId, actorId, 'pro_matching_rule_created', `Created matching rule "${name}" (minScore=${minScore}).`);
  saveDatabase(db);
  return { ok: true as const, rule };
}

export function toggleMatchingRule(
  actorId: string,
  communityId: string,
  ruleId: string,
  active: boolean,
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const db = ensureProArrays();
  const rule = db.proMatchingRules!.find((r) => r.id === ruleId && r.communityId === communityId);
  if (!rule) return { ok: false as const, status: 404, error: 'Matching rule not found.' };
  rule.active = active;
  rule.updatedAt = new Date().toISOString();
  appendAudit(communityId, actorId, 'pro_matching_rule_toggled', `${active ? 'Activated' : 'Paused'} matching rule "${rule.name}".`);
  saveDatabase(db);
  return { ok: true as const, rule };
}

export function deleteMatchingRule(
  actorId: string,
  communityId: string,
  ruleId: string,
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const db = ensureProArrays();
  const idx = db.proMatchingRules!.findIndex((r) => r.id === ruleId && r.communityId === communityId);
  if (idx === -1) return { ok: false as const, status: 404, error: 'Matching rule not found.' };
  const [removed] = db.proMatchingRules!.splice(idx, 1);
  appendAudit(communityId, actorId, 'pro_matching_rule_deleted', `Deleted matching rule "${removed.name}".`);
  saveDatabase(db);
  return { ok: true as const, deletedId: ruleId };
}

export function runMatchingPreview(
  actorId: string,
  communityId: string,
  ruleId?: string,
  isPlatformAdmin = false
) {
  const access = getProStudioAccess(actorId, communityId, isPlatformAdmin);
  if (!access.ok) return access;
  const db = ensureProArrays();
  const activeRules = ruleId
    ? db.proMatchingRules!.filter((r) => r.id === ruleId && r.communityId === communityId)
    : db.proMatchingRules!.filter((r) => r.communityId === communityId && r.active);
  if (ruleId && activeRules.length === 0) {
    return { ok: false as const, status: 404, error: 'Matching rule not found.' };
  }
  const rulesToUse: ProMatchingRule[] = activeRules.length > 0
    ? activeRules
    : [{
        id: 'default_baseline',
        communityId,
        name: 'Default Overlap Baseline',
        minScore: 25,
        requiredTags: [],
        preferredHelpTypes: [],
        autoPrioritizeUrgent: true,
        maxSuggestions: 12,
        active: true,
        createdBy: 'system',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }];

  const requests = (db.requests || []).filter((r) => r.communityId === communityId && (r.status === 'open' || r.status === 'matched'));
  const offers = (db.offers || []).filter((o) => o.communityId === communityId && o.status !== 'declined');
  const exchangeOffers = (db.skillExchangeListings || []).filter((l) => l.kind === 'offer' && l.scope === 'public' && l.status === 'open');

  const pairs: MatchingCandidatePair[] = [];
  for (const rule of rulesToUse) {
    for (const req of requests) {
      const reqSkills = (req.skillsRequired || []).map((s) => String(s).toLowerCase());
      const reqText = `${req.title} ${req.description} ${reqSkills.join(' ')}`.toLowerCase();
      const reqTags = new Set(reqSkills);
      const urgent = req.priority === 'high' || req.priority === 'urgent';
      if (rule.requiredTags.length > 0 && !rule.requiredTags.some((t) => reqTags.has(t) || reqText.includes(t))) {
        continue;
      }

      const candidates = [
        ...offers.map((o) => ({
          id: o.id,
          title: o.proposedHelp.slice(0, 80),
          ownerId: o.memberId,
          tags: (o.skills || []).map((s) => String(s).toLowerCase()),
          text: `${o.proposedHelp} ${o.experienceDescription}`.toLowerCase(),
          helpType: String(req.category || 'offer').toLowerCase(),
          source: 'community_offer' as const
        })),
        ...exchangeOffers.map((l) => ({
          id: l.id,
          title: l.title,
          ownerId: l.userId,
          tags: (l.skills || []).map((s) => String(s).toLowerCase()),
          text: `${l.title} ${l.description}`.toLowerCase(),
          helpType: String(l.helpType || 'skill').toLowerCase(),
          source: 'skill_exchange' as const
        }))
      ];

      for (const cand of candidates) {
        if (cand.ownerId === req.creatorId) continue;
        let score = 0;
        const reasons: string[] = [];
        const tagMatches = cand.tags.filter((t) => reqTags.has(t) || reqText.includes(t));
        if (tagMatches.length > 0) {
          score += Math.min(55, tagMatches.length * 25);
          reasons.push(`Skill overlap: ${tagMatches.slice(0, 3).join(', ')}`);
        }
        const wordHits = rule.requiredTags.filter((t) => cand.text.includes(t) || cand.tags.includes(t));
        if (wordHits.length > 0) {
          score += 20;
          reasons.push(`Rule tag match: ${wordHits.join(', ')}`);
        }
        if (rule.preferredHelpTypes.length > 0 && rule.preferredHelpTypes.includes(cand.helpType)) {
          score += 15;
          reasons.push(`Preferred help type: ${cand.helpType}`);
        }
        if (rule.autoPrioritizeUrgent && urgent) {
          score += 15;
          reasons.push('Urgent request boost');
        }
        // Fallback word similarity when structured skill tags are sparse
        if (score === 0) {
          const reqWords = req.title.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
          const shared = reqWords.filter((w) => cand.text.includes(w));
          if (shared.length > 0) {
            score += Math.min(40, shared.length * 15);
            reasons.push(`Title keyword match: ${shared.slice(0, 2).join(', ')}`);
          }
        }
        score = Math.min(100, score);
        if (score >= rule.minScore) {
          pairs.push({
            requestId: req.id,
            requestTitle: req.title,
            offerId: cand.id,
            offerTitle: cand.title,
            offerSource: cand.source,
            score,
            reasons,
            urgent,
            appliedRuleId: rule.id,
            appliedRuleName: rule.name
          });
        }
      }
    }
  }

  const deduped = new Map<string, MatchingCandidatePair>();
  for (const p of pairs) {
    const key = `${p.requestId}::${p.offerId}`;
    const existing = deduped.get(key);
    if (!existing || p.score > existing.score) deduped.set(key, p);
  }
  const sorted = Array.from(deduped.values())
    .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || b.score - a.score)
    .slice(0, rulesToUse[0]?.maxSuggestions || 12);

  return {
    ok: true as const,
    rulesEvaluated: rulesToUse.length,
    requestsScanned: requests.length,
    offersScanned: offers.length + exchangeOffers.length,
    matches: sorted
  };
}

// ---------------------------------------------------------------------------
// 2. TRUSTGRAPH EXPORT (JSON / CSV, PRIVACY-SAFE + SHA-256)
// ---------------------------------------------------------------------------
export function buildCommunityTrustGraph(communityId: string) {
  const db = ensureProArrays();
  const memberIds = new Set<string>(
    (db.memberships || [])
      .filter((m) => m.communityId === communityId && isMembershipActive(m))
      .map((m) => m.userId)
  );
  const comm = db.communities.find((c) => c.id === communityId);
  if (comm?.ownerId) memberIds.add(comm.ownerId);

  const nodeMap = new Map<string, TrustGraphNode>();
  const ensureNode = (uid: string) => {
    if (!nodeMap.has(uid)) {
      const u = db.users.find((x) => x.id === uid);
      nodeMap.set(uid, {
        userId: uid,
        displayName: u?.name || 'Member',
        verifiedContributions: 0,
        mutualExchanges: 0,
        attestations: 0,
        trustScore: 0
      });
    }
    return nodeMap.get(uid)!;
  };
  const edges: TrustGraphEdge[] = [];

  // Verified contributions
  for (const c of db.contributions || []) {
    if (c.communityId !== communityId || c.reviewStatus !== 'verified') continue;
    const n = ensureNode(c.memberId);
    n.verifiedContributions += 1;
    n.trustScore += 15;
    if (c.secondPartyId && c.secondPartyId !== c.memberId) {
      ensureNode(c.secondPartyId);
      edges.push({
        fromUserId: c.memberId,
        toUserId: c.secondPartyId,
        kind: 'verified_contribution',
        weight: 2,
        sourceId: c.id,
        occurredAt: c.submissionDate || c.createdAt || ''
      });
    }
  }

  // Mutual attestations
  for (const a of db.attestations || []) {
    if (a.communityId !== communityId || !a.partyOneConfirmed || !a.partyTwoConfirmed) continue;
    ensureNode(a.partyOneId).attestations += 1;
    ensureNode(a.partyOneId).trustScore += 10;
    ensureNode(a.partyTwoId).attestations += 1;
    ensureNode(a.partyTwoId).trustScore += 10;
    edges.push({
      fromUserId: a.partyOneId,
      toUserId: a.partyTwoId,
      kind: 'mutual_attestation',
      weight: 3,
      sourceId: a.id,
      occurredAt: (a as any).createdAt || ''
    });
  }

  // Completed mutual skill exchanges involving community members
  for (const m of db.skillExchangeMatches || []) {
    if (m.status !== 'completed') continue;
    if (!memberIds.has(m.initiatorId) && !memberIds.has(m.recipientId)) continue;
    ensureNode(m.initiatorId).mutualExchanges += 1;
    ensureNode(m.initiatorId).trustScore += 12;
    ensureNode(m.recipientId).mutualExchanges += 1;
    ensureNode(m.recipientId).trustScore += 12;
    edges.push({
      fromUserId: m.initiatorId,
      toUserId: m.recipientId,
      kind: 'mutual_exchange',
      weight: 2,
      sourceId: m.id,
      occurredAt: m.updatedAt || m.createdAt || ''
    });
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) => b.trustScore - a.trustScore);
  return {
    communityId,
    generatedAt: new Date().toISOString(),
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes,
    edges
  };
}

export function exportTrustGraph(
  actorId: string,
  communityId: string,
  format: 'json' | 'csv',
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const graph = buildCommunityTrustGraph(communityId);
  let content: string;
  let mimeType: string;
  let filename: string;
  if (format === 'csv') {
    const header = ['edge_kind', 'from_user_id', 'to_user_id', 'weight', 'source_id', 'occurred_at'].map(csvCell).join(',');
    const rows = graph.edges.map((e) =>
      [e.kind, e.fromUserId, e.toUserId, e.weight, e.sourceId, e.occurredAt].map(csvCell).join(',')
    );
    content = [header, ...rows].join('\n');
    mimeType = 'text/csv;charset=utf-8';
    filename = `trustgraph-${communityId}-${Date.now()}.csv`;
  } else {
    content = JSON.stringify(graph, null, 2);
    mimeType = 'application/json;charset=utf-8';
    filename = `trustgraph-${communityId}-${Date.now()}.json`;
  }
  const checksumSha256 = sha256Hex(content);
  const record: ProExportRecord = {
    id: makeId('exp'),
    communityId,
    exportType: 'trustgraph',
    format,
    recordCount: graph.edgeCount + graph.nodeCount,
    checksumSha256,
    createdBy: actorId,
    createdAt: new Date().toISOString()
  };
  const db = ensureProArrays();
  db.proExports!.unshift(record);
  appendAudit(
    communityId,
    actorId,
    'trustgraph_exported',
    `Exported TrustGraph (${format.toUpperCase()}, ${graph.nodeCount} nodes, ${graph.edgeCount} edges, sha256:${checksumSha256.slice(0, 12)}).`
  );
  saveDatabase(db);
  return { ok: true as const, record, filename, mimeType, content };
}

// ---------------------------------------------------------------------------
// 3. DISPUTES SLA QUEUE
// ---------------------------------------------------------------------------
function computeSlaState(item: ProDisputeSlaItem, nowMs = Date.now()) {
  if (item.status === 'resolved') return 'resolved' as const;
  const dueMs = new Date(item.dueAt).getTime();
  const remainingHours = Math.round(((dueMs - nowMs) / 3_600_000) * 10) / 10;
  if (remainingHours <= 0) return 'breached' as const;
  if (remainingHours <= Math.max(4, item.slaHours * 0.25)) return 'at_risk' as const;
  return 'on_track' as const;
}

export function listDisputeSlaQueue(communityId: string) {
  const db = ensureProArrays();
  const existing = db.proDisputeSlaItems!.filter((d) => d.communityId === communityId);
  const existingSources = new Set(existing.map((d) => `${d.sourceType}:${d.sourceId}`));
  const autoItems: Array<ProDisputeSlaItem & { slaState: ReturnType<typeof computeSlaState>; remainingHours: number }> = [];
  const nowMs = Date.now();

  for (const item of existing) {
    const remainingHours = Math.round(((new Date(item.dueAt).getTime() - nowMs) / 3_600_000) * 10) / 10;
    autoItems.push({ ...item, slaState: computeSlaState(item, nowMs), remainingHours });
  }

  // Pull open contribution disputes not yet wrapped in an SLA record
  for (const d of db.disputes || []) {
    if (d.communityId !== communityId || existingSources.has(`contribution_dispute:${d.id}`)) continue;
    const createdMs = new Date(d.createdAt || nowMs).getTime();
    const dueAt = new Date(createdMs + 48 * 3_600_000).toISOString();
    const mappedStatus: ProDisputeSlaItem['status'] =
      d.status === 'resolved' ? 'resolved' : d.status === 'appealed' ? 'escalated' : d.status === 'investigating' ? 'investigating' : 'open';
    const synth: ProDisputeSlaItem = {
      id: `auto_cd_${d.id}`,
      communityId,
      sourceType: 'contribution_dispute',
      sourceId: d.id,
      title: `Contribution Dispute (${d.contributionId})`,
      summary: d.reason,
      severity: d.status === 'appealed' ? 'high' : 'normal',
      status: mappedStatus,
      slaHours: 48,
      dueAt,
      assignedReviewerId: d.assignedReviewerId,
      resolutionNote: d.resolutionNotes,
      createdBy: d.filedById,
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: d.createdAt || new Date().toISOString(),
      history: (d.auditTrail || []).map((t) => ({ timestamp: t.timestamp, actorId: t.actorId, action: t.action }))
    };
    const remainingHours = Math.round(((new Date(dueAt).getTime() - nowMs) / 3_600_000) * 10) / 10;
    autoItems.push({ ...synth, slaState: computeSlaState(synth, nowMs), remainingHours });
  }

  // Pull disputed Skill Exchange matches linked to community members
  const memberIds = new Set(
    (db.memberships || []).filter((m) => m.communityId === communityId && isMembershipActive(m)).map((m) => m.userId)
  );
  for (const m of db.skillExchangeMatches || []) {
    if (m.status !== 'disputed' || existingSources.has(`exchange_dispute:${m.id}`)) continue;
    if (!memberIds.has(m.initiatorId) && !memberIds.has(m.recipientId)) continue;
    const createdMs = new Date(m.updatedAt || m.createdAt || nowMs).getTime();
    const dueAt = new Date(createdMs + 24 * 3_600_000).toISOString();
    const synth: ProDisputeSlaItem = {
      id: `auto_ex_${m.id}`,
      communityId,
      sourceType: 'exchange_dispute',
      sourceId: m.id,
      title: `Skill Exchange Dispute (${m.id})`,
      summary: m.disputeReason || 'Mutual outcome disputed.',
      severity: 'high',
      status: 'open',
      slaHours: 24,
      dueAt,
      createdBy: m.initiatorId,
      createdAt: m.updatedAt || m.createdAt || new Date().toISOString(),
      updatedAt: m.updatedAt || m.createdAt || new Date().toISOString(),
      history: []
    };
    const remainingHours = Math.round(((new Date(dueAt).getTime() - nowMs) / 3_600_000) * 10) / 10;
    autoItems.push({ ...synth, slaState: computeSlaState(synth, nowMs), remainingHours });
  }

  return autoItems.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
}

export function createDisputeSlaCase(
  actorId: string,
  communityId: string,
  input: {
    title: string;
    summary: string;
    severity?: ProDisputeSlaItem['severity'];
    slaHours?: number;
    sourceType?: ProDisputeSlaItem['sourceType'];
    sourceId?: string;
    assignedReviewerId?: string;
  },
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const title = cleanStr(input.title, 120);
  const summary = cleanStr(input.summary, 600);
  if (title.length < 4 || summary.length < 6) {
    return { ok: false as const, status: 400, error: 'Title (min 4 chars) and summary (min 6 chars) are required.' };
  }
  const severity: ProDisputeSlaItem['severity'] =
    input.severity === 'critical' ? 'critical' : input.severity === 'high' ? 'high' : 'normal';
  const defaultHours = severity === 'critical' ? 8 : severity === 'high' ? 24 : 48;
  const slaHours = Math.max(1, Math.min(720, Math.round(Number(input.slaHours ?? defaultHours))));
  const now = new Date();
  const item: ProDisputeSlaItem = {
    id: makeId('sla'),
    communityId,
    sourceType: input.sourceType || 'manual',
    sourceId: cleanStr(input.sourceId || 'manual', 80),
    title,
    summary,
    severity,
    status: 'open',
    slaHours,
    dueAt: new Date(now.getTime() + slaHours * 3_600_000).toISOString(),
    assignedReviewerId: input.assignedReviewerId ? cleanStr(input.assignedReviewerId, 80) : actorId,
    createdBy: actorId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    history: [{ timestamp: now.toISOString(), actorId, action: 'created', note: `SLA target: ${slaHours}h (${severity})` }]
  };
  const db = ensureProArrays();
  db.proDisputeSlaItems!.unshift(item);
  appendAudit(communityId, actorId, 'dispute_sla_created', `Opened SLA case "${title}" (${severity}, ${slaHours}h).`);
  saveDatabase(db);
  return { ok: true as const, item };
}

export function updateDisputeSlaCase(
  actorId: string,
  communityId: string,
  itemId: string,
  input: {
    status: ProDisputeSlaItem['status'];
    resolutionNote?: string;
    assignedReviewerId?: string;
    slaHours?: number;
  },
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const allowedStatuses: ProDisputeSlaItem['status'][] = ['open', 'investigating', 'escalated', 'resolved'];
  if (!allowedStatuses.includes(input.status)) {
    return { ok: false as const, status: 400, error: 'Invalid SLA status transition.' };
  }
  const db = ensureProArrays();
  const now = new Date();
  let item = db.proDisputeSlaItems!.find((d) => d.id === itemId && d.communityId === communityId);

  // Materialize auto-imported dispute into persisted SLA queue on first action
  if (!item && (itemId.startsWith('auto_cd_') || itemId.startsWith('auto_ex_'))) {
    const queue = listDisputeSlaQueue(communityId);
    const match = queue.find((q) => q.id === itemId);
    if (match) {
      item = {
        id: makeId('sla'),
        communityId,
        sourceType: match.sourceType,
        sourceId: match.sourceId,
        title: match.title,
        summary: match.summary,
        severity: match.severity,
        status: match.status,
        slaHours: match.slaHours,
        dueAt: match.dueAt,
        assignedReviewerId: match.assignedReviewerId,
        resolutionNote: match.resolutionNote,
        createdBy: match.createdBy,
        createdAt: match.createdAt,
        updatedAt: now.toISOString(),
        history: [...match.history]
      };
      db.proDisputeSlaItems!.unshift(item);
    }
  }
  if (!item) return { ok: false as const, status: 404, error: 'SLA dispute case not found.' };

  const note = cleanStr(input.resolutionNote, 400);
  if (input.status === 'resolved' && note.length < 5) {
    return { ok: false as const, status: 400, error: 'A resolution note (min 5 chars) is required to resolve a dispute.' };
  }
  item.status = input.status;
  if (note) item.resolutionNote = note;
  if (input.assignedReviewerId) item.assignedReviewerId = cleanStr(input.assignedReviewerId, 80);
  if (Number.isFinite(Number(input.slaHours)) && Number(input.slaHours) >= 1) {
    item.slaHours = Math.min(720, Math.round(Number(input.slaHours)));
    item.dueAt = new Date(new Date(item.createdAt).getTime() + item.slaHours * 3_600_000).toISOString();
  }
  item.updatedAt = now.toISOString();
  if (input.status === 'resolved') item.resolvedAt = now.toISOString();
  item.history.push({ timestamp: now.toISOString(), actorId, action: `status:${input.status}`, note: note || undefined });

  // Propagate resolution back to underlying Contribution Dispute if linked
  if (item.sourceType === 'contribution_dispute') {
    const d = (db.disputes || []).find((x) => x.id === item.sourceId && x.communityId === communityId);
    if (d) {
      d.status = input.status === 'resolved' ? 'resolved' : input.status === 'escalated' ? 'appealed' : input.status === 'investigating' ? 'investigating' : 'open';
      if (note) d.resolutionNotes = note;
      d.auditTrail.push({ timestamp: now.toISOString(), actorId, action: `sla_${input.status}` });
    }
  }
  appendAudit(communityId, actorId, 'dispute_sla_updated', `SLA case "${item.title}" → ${input.status}${note ? ` (${note})` : ''}.`);
  saveDatabase(db);
  return { ok: true as const, item };
}

// ---------------------------------------------------------------------------
// 4. AUDIT COMPLIANCE EXPORT (FILTERED, REDACTED, SHA-256 MANIFEST)
// ---------------------------------------------------------------------------
export function exportAuditCompliance(
  actorId: string,
  communityId: string,
  opts: {
    format?: 'json' | 'csv';
    fromDate?: string;
    toDate?: string;
    actionFilter?: string;
    actorFilter?: string;
  },
  isPlatformAdmin = false
) {
  const access = requireProEntitlement(getProStudioAccess(actorId, communityId, isPlatformAdmin));
  if (!access.ok) return access;
  const db = ensureProArrays();
  const format: 'json' | 'csv' = opts.format === 'csv' ? 'csv' : 'json';
  const fromMs = opts.fromDate ? new Date(opts.fromDate).getTime() : NaN;
  const toMs = opts.toDate ? new Date(opts.toDate).getTime() : NaN;
  const actionQ = cleanStr(opts.actionFilter, 80).toLowerCase();
  const actorQ = cleanStr(opts.actorFilter, 80).toLowerCase();

  const rows = (db.auditLogs || [])
    .filter((l) => l.communityId === communityId)
    .filter((l) => {
      const ts = new Date(l.timestamp).getTime();
      if (Number.isFinite(fromMs) && ts < fromMs) return false;
      if (Number.isFinite(toMs) && ts > toMs) return false;
      if (actionQ && !String(l.action || '').toLowerCase().includes(actionQ)) return false;
      if (actorQ && !String(l.actorId || '').toLowerCase().includes(actorQ)) return false;
      return true;
    })
    .map((l) => ({
      id: l.id,
      communityId: l.communityId,
      actorId: l.actorId,
      action: l.action,
      details: redactText(String(l.details || '')),
      timestamp: l.timestamp
    }));

  // Strip any unexpected sensitive keys defensively
  const sanitized = rows.map((r) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      if (!REDACTED_KEY_PATTERN.test(k)) out[k] = v;
    }
    return out;
  });

  const filters: Record<string, string> = {};
  if (opts.fromDate) filters.fromDate = cleanStr(opts.fromDate, 40);
  if (opts.toDate) filters.toDate = cleanStr(opts.toDate, 40);
  if (actionQ) filters.actionFilter = actionQ;
  if (actorQ) filters.actorFilter = actorQ;

  let content: string;
  let mimeType: string;
  let filename: string;
  if (format === 'csv') {
    const header = ['id', 'communityId', 'actorId', 'action', 'details', 'timestamp'].map(csvCell).join(',');
    const lines = sanitized.map((r) =>
      [r.id, r.communityId, r.actorId, r.action, r.details, r.timestamp].map(csvCell).join(',')
    );
    content = [header, ...lines].join('\n');
    mimeType = 'text/csv;charset=utf-8';
    filename = `audit-compliance-${communityId}-${Date.now()}.csv`;
  } else {
    content = JSON.stringify(
      {
        communityId,
        generatedAt: new Date().toISOString(),
        exportedBy: actorId,
        filters,
        recordCount: sanitized.length,
        records: sanitized
      },
      null,
      2
    );
    mimeType = 'application/json;charset=utf-8';
    filename = `audit-compliance-${communityId}-${Date.now()}.json`;
  }

  const checksumSha256 = sha256Hex(content);
  const record: ProExportRecord = {
    id: makeId('exp'),
    communityId,
    exportType: 'audit_compliance',
    format,
    recordCount: sanitized.length,
    checksumSha256,
    filters,
    createdBy: actorId,
    createdAt: new Date().toISOString()
  };
  db.proExports!.unshift(record);
  appendAudit(
    communityId,
    actorId,
    'audit_compliance_exported',
    `Exported Audit Compliance (${format.toUpperCase()}, ${sanitized.length} records, sha256:${checksumSha256.slice(0, 12)}).`
  );
  saveDatabase(db);
  return { ok: true as const, record, filename, mimeType, content };
}

export function getProStudioSnapshot(actorId: string, communityId: string, isPlatformAdmin = false) {
  const access = getProStudioAccess(actorId, communityId, isPlatformAdmin);
  if (!access.ok) return access;
  const db = ensureProArrays();
  return {
    ok: true as const,
    role: access.role,
    proEntitled: access.proEntitled,
    entitlementSource: access.entitlementSource,
    rules: listMatchingRules(communityId),
    disputeQueue: listDisputeSlaQueue(communityId),
    trustGraphPreview: buildCommunityTrustGraph(communityId),
    exports: db.proExports!.filter((e) => e.communityId === communityId).slice(0, 20),
    auditCount: (db.auditLogs || []).filter((l) => l.communityId === communityId).length
  };
}
