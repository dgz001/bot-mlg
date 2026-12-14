BEGIN;
ALTER TABLE mlg_bot.inbox
  ADD COLUMN IF NOT EXISTS mentioned_user_id text
  REFERENCES mlg_bot.users(id);
INSERT INTO mlg_bot.schema_migrations(version) VALUES (24)
ON CONFLICT DO NOTHING;
COMMIT;
