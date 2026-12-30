-- Separate company reporting relationships from application access roles.
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS manager_id INT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_manager_active ON users(manager_id, is_active);
