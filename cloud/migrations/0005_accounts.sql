CREATE TABLE go_accounts (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  household_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(household_id, profile_id),
  FOREIGN KEY(household_id, profile_id) REFERENCES profiles(household_id, id)
);

CREATE TABLE go_sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL REFERENCES go_accounts(username),
  expires_at INTEGER NOT NULL
);
CREATE INDEX go_sessions_user ON go_sessions(username);
CREATE INDEX go_sessions_expiry ON go_sessions(expires_at);
