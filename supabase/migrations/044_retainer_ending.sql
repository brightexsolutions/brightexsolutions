-- Ending a retainer, said plainly.
--
-- 043 could end a retainer, but only as "stop now" behind a one-line confirm.
-- A retainer is usually ended with notice: the client says in December that
-- January is their last month. retainer_ended_on already holds the last day of
-- service; this migration lets it be in the future, and records why.
--
-- While the date is ahead, the retainer stays active and keeps billing; no
-- period that starts after it is ever invoiced, and the recurring-billing cron
-- marks the retainer ended once the date has passed.

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS retainer_end_reason text;

GRANT ALL ON projects TO service_role;
