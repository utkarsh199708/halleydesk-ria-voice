-- Outcome events waiting to go to the Halley Desk collector (ticket X-10, docs/outcome-events.md).
-- A row is written in the transaction that saves the business change; a background sender
-- delivers it. With HD_EVENTS=off the table stays empty.
-- The body holds no personal data: policies and calls appear only as keyed hashes.
CREATE TABLE hd_events_outbox (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- the same business fact always has the same id, so it is stored (and sent) once
  event_id      uuid        NOT NULL UNIQUE,
  event_name    text        NOT NULL,
  -- the exact JSON sent; kept as text so every attempt sends the same bytes
  body          text        NOT NULL,
  status        text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'delivered', 'failed')),
  attempts      integer     NOT NULL DEFAULT 0,
  next_try_at   timestamptz NOT NULL,
  created_at    timestamptz NOT NULL,
  locked_at     timestamptz,
  -- the collector's last answer code, and why the row is waiting or was given up (no event body, no credential)
  last_code     integer,
  last_error    text,
  delivered_at  timestamptz
);
CREATE INDEX hd_events_outbox_due ON hd_events_outbox (next_try_at, seq) WHERE status = 'pending';
CREATE INDEX hd_events_outbox_sending ON hd_events_outbox (locked_at) WHERE status = 'sending';
