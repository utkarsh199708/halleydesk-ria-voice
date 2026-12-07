-- Halley Desk shared sign-in (HD_SSO). Nothing here is read or written while HD_SSO=off.
-- Numbered 004 so it does not meet the outcome events migration made at the same time.

-- The person in the identity service that an account belongs to (the token's `sub`).
ALTER TABLE users ADD COLUMN hd_sub text;
CREATE UNIQUE INDEX users_hd_sub ON users (hd_sub) WHERE hd_sub IS NOT NULL;

-- A session made by the shared sign-in also holds: the identity service's person and session,
-- its refresh token and id token (encrypted with a key made from the client secret), what it
-- last said about the person (email, roles, dealer code), when it must be asked again, and
-- when it was last asked without an answer.
ALTER TABLE sessions ADD COLUMN hd_sub text;
ALTER TABLE sessions ADD COLUMN hd_sid text;
ALTER TABLE sessions ADD COLUMN hd_refresh_token text;
ALTER TABLE sessions ADD COLUMN hd_id_token text;
ALTER TABLE sessions ADD COLUMN hd_identity jsonb;
ALTER TABLE sessions ADD COLUMN check_again_at timestamptz;
ALTER TABLE sessions ADD COLUMN check_tried_at timestamptz;
CREATE INDEX sessions_hd_sid ON sessions (hd_sid) WHERE hd_sid IS NOT NULL;
CREATE INDEX sessions_hd_sub ON sessions (hd_sub) WHERE hd_sub IS NOT NULL;
