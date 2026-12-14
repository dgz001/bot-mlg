BEGIN;
ALTER TABLE mlg_bot.inbox
  ADD COLUMN IF NOT EXISTS group_subject text
  CHECK (group_subject IS NULL OR length(group_subject) <= 100);
INSERT INTO mlg_bot.schema_migrations(version) VALUES (26)
ON CONFLICT DO NOTHING;
COMMIT;
