-- Wrong-password limit: after 5 wrong tries, that login name is blocked for 15 minutes.
-- One row per login name (lower case), whether or not that user exists,
-- so the block never reveals which usernames are real.
CREATE TABLE login_failures (
  login          text PRIMARY KEY CHECK (login = lower(login) AND login <> ''),
  failures       integer NOT NULL CHECK (failures > 0),
  last_failed_at timestamptz NOT NULL
);

-- Old rows are deleted by age, so finding them must be fast.
CREATE INDEX idx_login_failures_last_failed ON login_failures (last_failed_at);
