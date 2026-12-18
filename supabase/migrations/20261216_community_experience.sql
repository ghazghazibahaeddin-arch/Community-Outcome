-- Community OS — Community Experience & Gamification Layer Migration
-- Non-destructive migration adding opt-in engagement, challenges, badges, kudos, QOTD & mutual matching tables.

CREATE TABLE IF NOT EXISTS community_experience_settings (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL UNIQUE REFERENCES communities(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  enable_check_in BOOLEAN NOT NULL DEFAULT TRUE,
  enable_daily_quest BOOLEAN NOT NULL DEFAULT TRUE,
  enable_leaderboard BOOLEAN NOT NULL DEFAULT TRUE,
  default_leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  enable_challenges BOOLEAN NOT NULL DEFAULT TRUE,
  enable_badges BOOLEAN NOT NULL DEFAULT TRUE,
  enable_team_competitions BOOLEAN NOT NULL DEFAULT TRUE,
  enable_kudos BOOLEAN NOT NULL DEFAULT TRUE,
  enable_meet_someone BOOLEAN NOT NULL DEFAULT TRUE,
  enable_qotd BOOLEAN NOT NULL DEFAULT TRUE,
  skill_of_the_week TEXT,
  skill_of_the_week_reason TEXT,
  active_qotd_prompt TEXT,
  active_qotd_prompt_ar TEXT,
  featured_memory_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_check_ins (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_key TEXT NOT NULL,
  streak_count INTEGER NOT NULL DEFAULT 1,
  longest_streak INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, user_id, date_key)
);

CREATE TABLE IF NOT EXISTS daily_quest_completions (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_key TEXT NOT NULL,
  quest_key TEXT NOT NULL,
  quest_title TEXT NOT NULL,
  quest_title_ar TEXT,
  linked_entity_type TEXT NOT NULL,
  linked_entity_id TEXT,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, user_id, date_key)
);

CREATE TABLE IF NOT EXISTS qotd_prompts (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  date_key TEXT NOT NULL,
  prompt TEXT NOT NULL,
  prompt_ar TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, date_key)
);

CREATE TABLE IF NOT EXISTS qotd_responses (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  prompt_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, user_id, date_key)
);

CREATE TABLE IF NOT EXISTS kudos_records (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_entity_type TEXT NOT NULL,
  linked_entity_id TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_challenges (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_ar TEXT,
  description TEXT NOT NULL DEFAULT '',
  description_ar TEXT,
  mode TEXT NOT NULL DEFAULT 'collective',
  schedule TEXT NOT NULL DEFAULT 'weekly',
  metric TEXT NOT NULL DEFAULT 'verified_contributions',
  target_count INTEGER NOT NULL DEFAULT 5,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_pro_feature BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS challenge_participants (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES community_challenges(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (challenge_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_teams (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_ar TEXT,
  color TEXT NOT NULL DEFAULT '#6366f1',
  member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_badges (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  badge_key TEXT NOT NULL,
  title TEXT NOT NULL,
  title_ar TEXT,
  description TEXT NOT NULL DEFAULT '',
  description_ar TEXT,
  icon TEXT NOT NULL DEFAULT 'Award',
  criteria_type TEXT NOT NULL,
  threshold INTEGER,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, badge_key)
);

CREATE TABLE IF NOT EXISTS earned_badges (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_key TEXT NOT NULL,
  title TEXT NOT NULL,
  title_ar TEXT,
  description TEXT NOT NULL DEFAULT '',
  description_ar TEXT,
  icon TEXT NOT NULL DEFAULT 'Award',
  criteria_type TEXT NOT NULL,
  tier_source TEXT NOT NULL DEFAULT 'core',
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  period_key TEXT,
  UNIQUE (community_id, user_id, badge_key)
);

CREATE TABLE IF NOT EXISTS member_experience_prefs (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  meet_someone_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  public_cards_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS meet_matches (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  week_key TEXT NOT NULL,
  user_one_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_two_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  reason TEXT NOT NULL DEFAULT '',
  reason_ar TEXT,
  user_one_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  user_two_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'suggested',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  matched_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_daily_check_ins_comm_date ON daily_check_ins(community_id, date_key);
CREATE INDEX IF NOT EXISTS idx_kudos_comm_created ON kudos_records(community_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_earned_badges_user_comm ON earned_badges(user_id, community_id);
CREATE INDEX IF NOT EXISTS idx_challenges_comm_status ON community_challenges(community_id, status);
CREATE INDEX IF NOT EXISTS idx_meet_matches_comm_week ON meet_matches(community_id, week_key);

ALTER TABLE community_experience_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_quest_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qotd_prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE qotd_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudos_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE challenge_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE earned_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_experience_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE meet_matches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON community_experience_settings, daily_check_ins, daily_quest_completions, qotd_prompts, qotd_responses, kudos_records, community_challenges, challenge_participants, community_teams, custom_badges, earned_badges, member_experience_prefs, meet_matches FROM PUBLIC;
GRANT ALL ON community_experience_settings, daily_check_ins, daily_quest_completions, qotd_prompts, qotd_responses, kudos_records, community_challenges, challenge_participants, community_teams, custom_badges, earned_badges, member_experience_prefs, meet_matches TO service_role;
