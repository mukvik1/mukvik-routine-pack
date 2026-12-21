ALTER TABLE standard_subscriptions
  ADD COLUMN IF NOT EXISTS amount_usd_cents INTEGER CHECK (amount_usd_cents > 0);

ALTER TABLE standard_upgrade_invoices
  ADD COLUMN IF NOT EXISTS amount_usd_cents INTEGER CHECK (amount_usd_cents > 0);
