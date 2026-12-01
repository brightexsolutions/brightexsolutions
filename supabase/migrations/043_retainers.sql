-- Retainers: moving a client from a finished one-time project onto a recurring
-- engagement, and billing it period by period.
--
-- A retainer has been a checkbox on a project since 001: is_retainer, a cycle
-- and a monthly rate. Nothing acted on it. The project sheet said "create an
-- invoice each billing cycle from the Invoices module", which is the app asking
-- a person to be the cron job, and the first month that person is busy is the
-- month the retainer silently goes unbilled.
--
-- The design decision, the same one 040 made for payment stages: a retainer
-- becomes ONE INVOICE PER BILLING PERIOD. Sending, reminders, overdue
-- detection, receipts, income records and the client's statement all already
-- operate per invoice, so a retainer expressed as a run of ordinary invoices
-- inherits every one of them. "Is March paid?" is a row, not a calculation.
--
-- The retainer itself stays a project (is_retainer = true), so tasks, the
-- portal, documents and the calendar keep working for it unchanged. The
-- one-time build it grew out of stays its own completed project, linked by
-- converted_from_project_id, so the history of the build is never rewritten
-- into the history of the retainer.

ALTER TABLE projects
  -- active | paused | ended. NULL for projects that are not retainers.
  -- Separate from projects.status because "live" describes the work and this
  -- describes the billing: a paused retainer is still a live site.
  ADD COLUMN IF NOT EXISTS retainer_status           text,
  ADD COLUMN IF NOT EXISTS retainer_started_on       date,
  ADD COLUMN IF NOT EXISTS retainer_ended_on         date,
  -- The first day of the next period that has not been invoiced yet. The cron
  -- raises that period's invoice once this date is reached, then advances it.
  ADD COLUMN IF NOT EXISTS retainer_next_billing_date date,
  -- The amount billed each period, in KES. Distinct from monthly_rate, which
  -- is the per-month figure: a quarterly retainer at 15,000 a month bills
  -- 45,000 a period, and both numbers are worth being able to read directly.
  ADD COLUMN IF NOT EXISTS retainer_amount           numeric,
  -- Days from the invoice being raised to it being due.
  ADD COLUMN IF NOT EXISTS retainer_due_days         int DEFAULT 7,
  -- What the fee covers, in the words the client agreed to. Printed on the
  -- client record and carried into the invoice notes.
  ADD COLUMN IF NOT EXISTS retainer_scope            text,
  -- The one-time project this retainer continues from.
  ADD COLUMN IF NOT EXISTS converted_from_project_id uuid REFERENCES projects(id) ON DELETE SET NULL;

ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS projects_retainer_status_check;
ALTER TABLE projects
  ADD CONSTRAINT projects_retainer_status_check
    CHECK (retainer_status IS NULL OR retainer_status IN ('active', 'paused', 'ended'));

-- The cron's query: active retainers whose next period has come due.
CREATE INDEX IF NOT EXISTS projects_retainer_billing_idx
  ON projects (retainer_next_billing_date)
  WHERE is_retainer AND retainer_status = 'active';
CREATE INDEX IF NOT EXISTS projects_converted_from_idx ON projects (converted_from_project_id);

-- Retainers that predate this migration carry on as active, but with no next
-- billing date: nothing is invoiced for them until someone sets one from the
-- client record. Guessing a date here would raise invoices for periods that
-- may already have been billed by hand.
UPDATE projects
SET retainer_status = CASE WHEN status IN ('completed', 'paused') THEN 'paused' ELSE 'active' END,
    retainer_started_on = COALESCE(retainer_started_on, start_date)
WHERE is_retainer AND retainer_status IS NULL;

ALTER TABLE invoices
  -- The period this invoice bills, inclusive at both ends. Set only on
  -- retainer invoices; this pair is what makes an invoice a retainer invoice.
  ADD COLUMN IF NOT EXISTS retainer_period_start date,
  ADD COLUMN IF NOT EXISTS retainer_period_end   date;

-- One invoice per retainer per period. The cron and the "bill now" button can
-- both run twice, or at the same moment, and the second attempt fails here
-- instead of double-billing a client. Cancelled and deleted invoices are
-- excluded so a period raised in error can be voided and raised again.
CREATE UNIQUE INDEX IF NOT EXISTS invoices_retainer_period_idx
  ON invoices (project_id, retainer_period_start)
  WHERE retainer_period_start IS NOT NULL AND deleted_at IS NULL AND status <> 'cancelled';

GRANT ALL ON projects TO service_role;
GRANT ALL ON invoices TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- SUBSCRIPTIONS A CLIENT PAYS US BACK FOR
-- ─────────────────────────────────────────────────────────────────────────────
-- A domain or hosting plan we renew on a client's behalf is money the client
-- owes us once a cycle, exactly like a retainer period, and until now it lived
-- only on the Subscriptions page: the renewal was recorded as our expense and
-- recovering it from the client depended on someone remembering to invoice it.
--
-- bill_client is opt-in per subscription, and off by default, because some
-- renewals are already covered by the client's retainer fee and invoicing
-- them separately would be charging twice. When on, the recurring-billing
-- cron drafts a renewal invoice ahead of the renewal date.

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS bill_client boolean DEFAULT false;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS subscription_id           uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  -- The renewal this invoice recovers, so one renewal is invoiced once.
  ADD COLUMN IF NOT EXISTS subscription_renewal_date date;

CREATE UNIQUE INDEX IF NOT EXISTS invoices_subscription_renewal_idx
  ON invoices (subscription_id, subscription_renewal_date)
  WHERE subscription_id IS NOT NULL AND deleted_at IS NULL AND status <> 'cancelled';

GRANT ALL ON subscriptions TO service_role;
