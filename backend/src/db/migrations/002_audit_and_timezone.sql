ALTER TABLE hr_policies
  ADD COLUMN IF NOT EXISTS company_timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS auth_version INT NOT NULL DEFAULT 0;

ALTER TABLE attendance ALTER COLUMN work_date DROP DEFAULT;

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  actor_id INT REFERENCES users(id) ON DELETE RESTRICT,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(120),
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  request_id VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_actor ON audit_events(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expiration ON refresh_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_desktop_handoffs_expiration ON desktop_handoffs(expires_at);

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events are append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_assigned_to_fkey;
ALTER TABLE tasks ADD CONSTRAINT tasks_assigned_to_fkey
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE time_logs DROP CONSTRAINT IF EXISTS time_logs_task_id_fkey;
ALTER TABLE time_logs ADD CONSTRAINT time_logs_task_id_fkey
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT;
ALTER TABLE time_logs DROP CONSTRAINT IF EXISTS time_logs_user_id_fkey;
ALTER TABLE time_logs ADD CONSTRAINT time_logs_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE leaves DROP CONSTRAINT IF EXISTS leaves_user_id_fkey;
ALTER TABLE leaves ADD CONSTRAINT leaves_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_user_id_fkey;
ALTER TABLE attendance ADD CONSTRAINT attendance_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE attendance_regularizations DROP CONSTRAINT IF EXISTS attendance_regularizations_user_id_fkey;
ALTER TABLE attendance_regularizations ADD CONSTRAINT attendance_regularizations_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
