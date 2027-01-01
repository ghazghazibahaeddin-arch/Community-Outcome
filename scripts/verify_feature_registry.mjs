// Automated audit of the Single Source of Truth Feature Registry against actual codebase files.
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_FEATURE_STATUSES,
  FEATURE_REGISTRY
} from '../lib/featureRegistry.ts';

let passed = 0;
let failed = 0;
function assert(cond, label, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL: ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

// 1. Unique IDs & allowed statuses ONLY
const ids = new Set();
const dupes = [];
for (const item of FEATURE_REGISTRY) {
  if (ids.has(item.id)) dupes.push(item.id);
  ids.add(item.id);
}
assert(dupes.length === 0, `All ${FEATURE_REGISTRY.length} Feature IDs are unique`, dupes.join(','));

const invalidStatuses = FEATURE_REGISTRY.filter((f) => !ALLOWED_FEATURE_STATUSES.includes(f.status));
assert(
  invalidStatuses.length === 0,
  'Every Feature Registry status strictly uses one of the 7 allowed spec statuses',
  invalidStatuses.map((f) => `${f.id}:${f.status}`).join(',')
);

// 2. Exact category counts
const byCat = (cat) => FEATURE_REGISTRY.filter((f) => f.category === cat);
assert(byCat('personal_growth').length === 12, 'Personal & Growth has all 12 core entries');
assert(byCat('member').length === 17, 'Member Features has all 17 entries');
assert(byCat('community_os').length === 22, 'Community OS has all 22 units');
assert(byCat('discover_play').length === 19, 'Discover & Play has all 19 features');
assert(byCat('open_rooms').length === 5, 'Open Rooms has all 5 room types');
assert(byCat('growth_loops').length === 8, 'Growth Engine Loops has all 8 independent viral loops');
assert(byCat('pro_studio').length === 20, 'Pro Studio has all 20 entries covering all 18 spec items');

// 3. Action Links match lib/types/index.ts exactly (no fabricated link_2_*)
const typesSrc = fs.readFileSync(path.join(process.cwd(), 'lib/types/index.ts'), 'utf8');
const linkTypeMatches = [...typesSrc.matchAll(/\|\s*'((?:link_\d+_[a-z_]+)|hub_multipurpose)'/g)].map((m) => m[1]);
const uniqueLinkTypes = [...new Set(linkTypeMatches)];
assert(uniqueLinkTypes.length === 26, 'lib/types/index.ts contains exact 26 LinkType entries (25 named + hub)', `got=${uniqueLinkTypes.length}`);
assert(!uniqueLinkTypes.some((l) => /^link_2([^0-9]|$)/.test(l)), 'link_2_* is absent in lib/types/index.ts (not invented)');
const regLinks = byCat('action_links').filter((f) => f.id !== 'act_link_2_missing').map((f) => f.id.replace(/^act_/, ''));
const missingLinks = uniqueLinkTypes.filter((l) => !regLinks.includes(l));
assert(missingLinks.length === 0, 'Every LinkType in lib/types/index.ts is registered in Feature Registry', missingLinks.join(','));
assert(
  FEATURE_REGISTRY.some((f) => f.id === 'act_link_2_missing' && f.status === 'Missing'),
  'Absent link_2_* is honestly marked Missing (not silently dropped or invented)'
);

// 4. Open Room types match lib/types/growth.ts
const growthSrc = fs.readFileSync(path.join(process.cwd(), 'lib/types/growth.ts'), 'utf8');
for (const rt of ['help_decide', 'review_work', 'improve_idea', 'quick_vote', 'brainstorm']) {
  assert(growthSrc.includes(`'${rt}'`), `Open Room type "${rt}" exists in lib/types/growth.ts`);
}

// 5. All 20 Telegram commands exist in lib/services/telegramBotProcessor.ts
const tgSrc = fs.readFileSync(path.join(process.cwd(), 'lib/services/telegramBotProcessor.ts'), 'utf8');
const tgCmds = [
  '/start', '/help', '/hub', '/community', '/profile', '/tasks', '/request', '/offer',
  '/contribute', '/events', '/polls', '/challenges', '/impact', '/settings',
  '/connect', '/setup', '/announce', '/stats', '/review', '/admin'
];
for (const cmd of tgCmds) {
  assert(tgSrc.includes(`'${cmd}'`), `Telegram command ${cmd} exists in telegramBotProcessor.ts`);
}

// 6. All 10 Discord slash commands exist in app/api/discord/register-commands/route.ts
const dcSrc = fs.readFileSync(path.join(process.cwd(), 'app/api/discord/register-commands/route.ts'), 'utf8');
const dcCmds = ['hub', 'community', 'profile', 'tasks', 'request', 'offer', 'contribute', 'events', 'polls', 'help'];
for (const cmd of dcCmds) {
  assert(dcSrc.includes(`name: '${cmd}'`), `Discord slash command /${cmd} exists in register-commands/route.ts`);
}

// 7. All internal href destinations resolve to real app/**/page.tsx routes
for (const item of FEATURE_REGISTRY) {
  if (item.destination.kind === 'href' && item.destination.href) {
    const clean = item.destination.href.split('?')[0].replace(/^\//, '');
    const pagePath = path.join(process.cwd(), 'app', clean, 'page.tsx');
    assert(fs.existsSync(pagePath), `Href /${clean} resolves to app/${clean}/page.tsx`, item.id);
  }
}

console.log(`Feature Registry Audit Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
