-- Server-only registry tables. Keep hirepros outside the Data API exposed schemas.
SELECT pg_advisory_xact_lock(78234611);
CREATE SCHEMA IF NOT EXISTS hirepros;
REVOKE ALL ON SCHEMA hirepros FROM PUBLIC;

CREATE TABLE IF NOT EXISTS hirepros.cards (
  name text PRIMARY KEY, skill text NOT NULL, endpoint text NOT NULL,
  demo boolean NOT NULL DEFAULT false, pay_to text, skills jsonb
);
CREATE TABLE IF NOT EXISTS hirepros.subscriptions (
  owner text NOT NULL, name text NOT NULL, active boolean NOT NULL,
  PRIMARY KEY (owner, name)
);
CREATE TABLE IF NOT EXISTS hirepros.runs (
  id text PRIMARY KEY, owner text NOT NULL, name text NOT NULL, verdict text,
  channel text, quote text, latency_ms integer, created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_by_name ON hirepros.runs(name);
CREATE TABLE IF NOT EXISTS hirepros.ledger (
  id text PRIMARY KEY, created_at bigint NOT NULL, direction text NOT NULL,
  agent_name text NOT NULL, amount_tinybars text NOT NULL, asset text NOT NULL,
  network text NOT NULL, counterparty text NOT NULL, purpose text NOT NULL,
  tx_id text NOT NULL, UNIQUE (direction, tx_id)
);
CREATE TABLE IF NOT EXISTS hirepros.review_receipts (
  secret_hash text PRIMARY KEY, job text UNIQUE NOT NULL, name text NOT NULL, buyer text
);
CREATE TABLE IF NOT EXISTS hirepros.hcs_reviews (
  job text PRIMARY KEY REFERENCES hirepros.runs(id), verdict text NOT NULL CHECK(verdict IN ('accept','reject')),
  topic text NOT NULL, tx_id text UNIQUE NOT NULL, sequence text, created_at timestamptz NOT NULL DEFAULT now()
);
