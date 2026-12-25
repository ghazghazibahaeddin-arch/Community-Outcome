// Verification test for Fix #1: reset_to_clean_production authorization, confirmation, scope, and dataMode preservation
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const DB_PATH = path.resolve('data/community_os_db.json');
const ORIGINAL_DB_BYTES = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;

const { getDatabase, saveDatabase, dbOperations } = await import('../lib/db/store.ts');
const { createSession } = await import('../lib/services/auth.ts');
const { POST } = await import('../app/api/data/route.ts');

function makePostReq(body, token) {
  return new NextRequest('http://localhost:3000/api/data', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:3000',
      'Host': 'localhost:3000',
      'Cookie': `community_os_session=${token}`
    },
    body: JSON.stringify(body)
  });
}

let passed = 0;
function pass(msg) {
  passed += 1;
  console.log(`PASS: ${msg}`);
}

try {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.dataMode = 'sandbox';

  const makeUser = (id, name, email, role = 'user') => {
    db.users.push({
      id, name, email, avatar: '', bio: '', platformRole: role, createdAt: now,
      identities: {},
      passport: { displayName: name, isPublic: true, skills: [], endorsements: [], badges: [], verifiedOutcomes: 0, trustScore: 0, completedChallenges: 0 },
      privacy: { showEmail: false, allowDiscovery: true, allowMessages: true, showActivity: true }
    });
  };
  makeUser('u_fix1_owner_a', 'Owner A', 'ownera@fix1.test', 'community_owner');
  makeUser('u_fix1_admin_a', 'Admin A', 'admina@fix1.test', 'user');
  makeUser('u_fix1_owner_b', 'Owner B', 'ownerb@fix1.test', 'community_owner');

  db.communities.push(
    {
      id: 'comm_fix1_a', name: 'Alpha Builders', slug: 'alpha-fix1', description: '',
      ownerId: 'u_fix1_owner_a', createdAt: now, updatedAt: now, privacyMode: 'public',
      contributionCategories: [], settings: { requireEvidence: false, allowPublicPassport: true }
    },
    {
      id: 'comm_fix1_b', name: 'Beta Creators', slug: 'beta-fix1', description: '',
      ownerId: 'u_fix1_owner_b', createdAt: now, updatedAt: now, privacyMode: 'public',
      contributionCategories: [], settings: { requireEvidence: false, allowPublicPassport: true }
    }
  );
  db.memberships.push(
    { id: 'm_fix1_oa', userId: 'u_fix1_owner_a', communityId: 'comm_fix1_a', role: 'community_owner', status: 'verified', joinedAt: now },
    { id: 'm_fix1_aa', userId: 'u_fix1_admin_a', communityId: 'comm_fix1_a', role: 'admin', status: 'verified', joinedAt: now },
    { id: 'm_fix1_ob', userId: 'u_fix1_owner_b', communityId: 'comm_fix1_b', role: 'community_owner', status: 'verified', joinedAt: now }
  );
  db.requests.push(
    { id: 'req_fix1_a', communityId: 'comm_fix1_a', authorId: 'u_fix1_owner_a', title: 'Alpha req', description: '', status: 'open', createdAt: now, updatedAt: now },
    { id: 'req_fix1_b', communityId: 'comm_fix1_b', authorId: 'u_fix1_owner_b', title: 'Beta req', description: '', status: 'open', createdAt: now, updatedAt: now }
  );
  db.outcomes.push(
    { id: 'out_fix1_a', communityId: 'comm_fix1_a', title: 'Alpha outcome', createdAt: now },
    { id: 'out_fix1_b', communityId: 'comm_fix1_b', title: 'Beta outcome', createdAt: now }
  );
  db.portfolioItems.push(
    { id: 'pf_fix1_personal', userId: 'u_fix1_owner_a', title: 'Personal entry', communityName: 'Personal', roleDescription: 'Author', featured: false, isPublic: true },
    { id: 'pf_fix1_a_out', userId: 'u_fix1_owner_a', outcomeRecordId: 'out_fix1_a', title: 'Alpha portfolio', communityName: 'Alpha Builders', roleDescription: 'Owner', featured: false, isPublic: true },
    { id: 'pf_fix1_b_out', userId: 'u_fix1_owner_b', outcomeRecordId: 'out_fix1_b', title: 'Beta portfolio', communityName: 'Beta Creators', roleDescription: 'Owner', featured: false, isPublic: true }
  );
  saveDatabase(db);

  const tokOwnerA = createSession('u_fix1_owner_a').rawToken;
  const tokAdminA = createSession('u_fix1_admin_a').rawToken;
  const tokOwnerB = createSession('u_fix1_owner_b').rawToken;

  // 1. Owner B trying to reset Owner A's community -> MUST be 403
  const rCross = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'comm_fix1_a', confirmCommunityName: 'Alpha Builders' } }, tokOwnerB));
  assert.equal(rCross.status, 403, `Expected 403 for cross-community owner, got ${rCross.status}`);
  assert.ok(getDatabase().requests.some((r) => r.id === 'req_fix1_a'), 'Alpha request must remain intact');
  pass('1. Cross-community owner receives 403 and cannot wipe another community');

  // 2. Empty communityId -> MUST be 400
  const rEmpty = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: '' } }, tokOwnerA));
  assert.equal(rEmpty.status, 400, `Expected 400 for empty communityId, got ${rEmpty.status}`);
  assert.ok(getDatabase().requests.some((r) => r.id === 'req_fix1_a'), 'Alpha request must remain intact');
  pass('2. Empty communityId rejected with 400');

  // 3. communityId === 'all' -> MUST be 400
  const rAll = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'all' } }, tokOwnerA));
  assert.equal(rAll.status, 400, `Expected 400 for communityId="all", got ${rAll.status}`);
  assert.ok(getDatabase().requests.some((r) => r.id === 'req_fix1_b'), 'Beta request must remain intact');
  pass('3. communityId="all" rejected with 400');

  // 4. Community admin (not ownerId) -> MUST be 403
  const rAdmin = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'comm_fix1_a', confirmCommunityName: 'Alpha Builders' } }, tokAdminA));
  assert.equal(rAdmin.status, 403, `Expected 403 for non-owner admin, got ${rAdmin.status}`);
  assert.ok(getDatabase().requests.some((r) => r.id === 'req_fix1_a'), 'Alpha request must remain intact');
  pass('4. Non-owner admin receives 403');

  // 5. Real owner without exact confirmCommunityName -> MUST be 400
  const rBadName = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'comm_fix1_a', confirmCommunityName: 'Wrong Name' } }, tokOwnerA));
  assert.equal(rBadName.status, 400, `Expected 400 for wrong confirmCommunityName, got ${rBadName.status}`);
  assert.ok(getDatabase().requests.some((r) => r.id === 'req_fix1_a'), 'Alpha request must remain intact');
  pass('5. Missing or mismatched confirmCommunityName rejected with 400');

  // 6. Direct store guard: dbOperations.resetToCleanProduction rejects empty / 'all'
  assert.throws(() => dbOperations.resetToCleanProduction(''));
  assert.throws(() => dbOperations.resetToCleanProduction('all'));
  pass('6. Store resetToCleanProduction rejects empty and "all" directly');

  // 7. Non-existent communityId -> MUST be 404
  const rMissing = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'comm_does_not_exist', confirmCommunityName: 'Nope' } }, tokOwnerA));
  assert.equal(rMissing.status, 404, `Expected 404 for unknown communityId, got ${rMissing.status}`);
  pass('7. Non-existent communityId rejected with 404');

  // 8. Real owner with exact confirmCommunityName -> 200, clears ONLY Alpha, keeps Beta, personal portfolio, and global dataMode
  const rOk = await POST(makePostReq({ action: 'reset_to_clean_production', payload: { communityId: 'comm_fix1_a', confirmCommunityName: 'Alpha Builders' } }, tokOwnerA));
  assert.equal(rOk.status, 200, `Expected 200 for authorized owner reset, got ${rOk.status}`);
  const after = getDatabase();
  assert.equal(after.dataMode, 'sandbox', 'Global dataMode must NOT be mutated');
  assert.equal(after.requests.some((r) => r.id === 'req_fix1_a'), false, 'Alpha request must be cleared');
  assert.equal(after.requests.some((r) => r.id === 'req_fix1_b'), true, 'Beta request must remain untouched');
  assert.equal(after.portfolioItems.some((p) => p.id === 'pf_fix1_a_out'), false, 'Alpha outcome portfolio must be removed');
  assert.equal(after.portfolioItems.some((p) => p.id === 'pf_fix1_personal'), true, 'Personal portfolio entry must be preserved');
  assert.equal(after.portfolioItems.some((p) => p.id === 'pf_fix1_b_out'), true, 'Beta portfolio must remain untouched');
  pass('8. Authorized owner reset clears only target community and preserves dataMode, other communities, and personal portfolio');

  console.log(`\nALL FIX #1 CHECKS PASSED (${passed}/${passed})`);
} finally {
  if (ORIGINAL_DB_BYTES !== null) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_BYTES);
  } else if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }
}
