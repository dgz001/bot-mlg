BEGIN;

CREATE TABLE IF NOT EXISTS mlg_bot.somador_negotiation_lists (
  user_id text NOT NULL REFERENCES mlg_bot.users(id) ON DELETE CASCADE,
  group_id text NOT NULL REFERENCES mlg_bot.groups(id) ON DELETE CASCADE,
  negotiation_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(negotiation_ids) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, group_id)
);

CREATE INDEX IF NOT EXISTS somador_negotiation_lists_expires_idx
  ON mlg_bot.somador_negotiation_lists (expires_at);

INSERT INTO mlg_bot.schema_migrations(version) VALUES (25)
ON CONFLICT DO NOTHING;

COMMIT;
