CREATE TABLE channel_posts (
  channel_id BIGINT PRIMARY KEY CHECK (channel_id < 0),
  revision BIGINT NOT NULL,
  banner TEXT NOT NULL,
  caption TEXT NOT NULL,
  label TEXT NOT NULL,
  style TEXT NOT NULL CHECK (style IN ('success','primary','danger')),
  bot_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','sending','sent','pinned')),
  message_id BIGINT,
  changed_at BIGINT NOT NULL
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON channel_posts TO stadium_app; END IF; END $$;
