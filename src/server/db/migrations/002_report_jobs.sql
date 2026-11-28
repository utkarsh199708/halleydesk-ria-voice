-- A call report that could not be applied when the call ended is kept as a job of its own
-- kind ('report'), so the queue can tell it from the effects the core records.
ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('effect', 'tick', 'report'));
