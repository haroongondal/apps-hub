-- Up to 5 unconfirmed lost-access requests live side by side, each with its own claim and confirm link, so a stranger's
-- request can neither replace the owner's nor block it. Rebuilt because SQLite can't drop the old one-row CHECK.
CREATE TABLE lost_request_new (
  id INTEGER PRIMARY KEY,
  claim_hash TEXT NOT NULL UNIQUE,
  confirm_hash TEXT NOT NULL UNIQUE,
  requested_at INTEGER NOT NULL,
  release_at INTEGER,
  cancelled INTEGER NOT NULL DEFAULT 0
);
INSERT INTO lost_request_new (id, claim_hash, confirm_hash, requested_at, release_at, cancelled)
  SELECT id, claim_hash, confirm_hash, requested_at, release_at, cancelled FROM lost_request;
DROP TABLE lost_request;
ALTER TABLE lost_request_new RENAME TO lost_request;

-- One anonymous lost-access request an hour per network: a hash of CF-Connecting-IP (never the address), kept for an hour.
CREATE TABLE lost_source (
  source TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL
);
