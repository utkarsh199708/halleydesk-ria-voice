-- First schema of the product. Records are JSON documents; the security tables
-- (activity log, users, sessions, jobs, phone numbers) are relational with real constraints.

-- Records: every kind of record the core keeps (policy, lead, call, task ...).
CREATE TABLE docs (
  kind        text        NOT NULL,
  id          text        NOT NULL,
  data        jsonb       NOT NULL,
  version     integer     NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, id)
);
-- equality filters are answered with containment (data @> '{"status":"due"}')
CREATE INDEX docs_data_gin ON docs USING gin (data jsonb_path_ops);

-- The one Rules document of this deployment.
CREATE TABLE rules (
  id          smallint    PRIMARY KEY CHECK (id = 1),
  data        jsonb       NOT NULL,
  version     integer     NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Gap-free counters (lead numbers, call numbers ...): incremented inside the transaction
-- that uses the number, so a rolled-back command leaves no hole.
CREATE TABLE counters (
  name   text   PRIMARY KEY,
  value  bigint NOT NULL
);

-- Small facts about this installation (the fingerprint of the data key).
CREATE TABLE meta (
  key         text        PRIMARY KEY,
  value       text        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- The Activity log. Append-only and hash-chained: each row's hash covers its own content
-- and the previous row's hash, so an edited, inserted or deleted row breaks the chain.
CREATE TABLE audit_log (
  seq        bigint      PRIMARY KEY CHECK (seq > 0),
  at         text        NOT NULL,
  at_ts      timestamptz NOT NULL,
  who        text        NOT NULL,
  role       text        NOT NULL,
  action     text        NOT NULL,
  text       text        NOT NULL,
  policy_no  text,
  prev_hash  char(64)    NOT NULL,
  hash       char(64)    NOT NULL UNIQUE
);
CREATE INDEX audit_log_policy ON audit_log (policy_no, seq);
CREATE INDEX audit_log_who ON audit_log (who, seq);

-- The end of the chain. Writers lock this row, which puts every append in one order even
-- when several transactions append at the same time.
CREATE TABLE audit_head (
  id    smallint PRIMARY KEY CHECK (id = 1),
  seq   bigint   NOT NULL,
  hash  char(64) NOT NULL
);
INSERT INTO audit_head (id, seq, hash) VALUES (1, 0, repeat('0', 64));

CREATE FUNCTION audit_log_refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The activity log is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER audit_log_no_update_or_delete BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_refuse_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_refuse_change();

-- People who sign in.
CREATE TABLE users (
  id                    text        PRIMARY KEY,
  email                 text        NOT NULL,
  name                  text        NOT NULL,
  role                  text        NOT NULL CHECK (role IN ('admin', 'desk', 'posp')),
  password_hash         text        NOT NULL,
  disabled              boolean     NOT NULL DEFAULT false,
  must_change_password  boolean     NOT NULL DEFAULT false,
  failed_attempts       integer     NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  last_login_at         timestamptz,
  password_changed_at   timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email ON users (email);
-- records name their owner by the person's name, so two people may not share one
CREATE UNIQUE INDEX users_name ON users (lower(name));

-- Sign-in sessions. Only a hash of the token is stored.
CREATE TABLE sessions (
  token_hash    char(64)    PRIMARY KEY,
  user_id       text        NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL,
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  ip            text,
  user_agent    text
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The outbox and the scheduler's queue.
CREATE TABLE jobs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text        NOT NULL CHECK (kind IN ('effect', 'tick')),
  payload      jsonb       NOT NULL,
  effect_type  text,
  policy_no    text,
  run_at       timestamptz NOT NULL,
  attempts     integer     NOT NULL DEFAULT 0,
  status       text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed', 'cancelled')),
  locked_at    timestamptz,
  locked_by    text,
  idem_key     text,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
-- a key is unique among jobs not yet finished; once done, the same key may be used again
CREATE UNIQUE INDEX jobs_pending_key ON jobs (idem_key) WHERE idem_key IS NOT NULL AND status IN ('pending', 'running');
CREATE INDEX jobs_due ON jobs (run_at, id) WHERE status = 'pending';
CREATE INDEX jobs_running ON jobs (locked_at) WHERE status = 'running';
CREATE INDEX jobs_policy ON jobs (policy_no) WHERE status = 'pending';

-- Full phone numbers, encrypted. The only place they exist.
CREATE TABLE phone_vault (
  policy_no    text        PRIMARY KEY,
  lookup       char(64)    NOT NULL,
  nonce        text        NOT NULL,
  ciphertext   text        NOT NULL,
  tag          text        NOT NULL,
  key_version  smallint    NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phone_vault_lookup ON phone_vault (lookup);

-- Each customer list import: its summary and the file of rows that were not taken.
CREATE TABLE import_batches (
  id            text        PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  by_id         text        NOT NULL,
  by_name       text        NOT NULL,
  file_name     text        NOT NULL,
  summary       jsonb       NOT NULL,
  reject_count  integer     NOT NULL DEFAULT 0,
  rejects_csv   text
);
