ALTER TABLE time_logs
  ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_time_logs_stale_active
  ON time_logs(last_heartbeat)
  WHERE ended_at IS NULL;
