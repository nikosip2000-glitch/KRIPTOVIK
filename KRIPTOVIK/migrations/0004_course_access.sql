PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS kv_course_access (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_title TEXT NOT NULL,
  access_type TEXT NOT NULL DEFAULT 'self-study',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course_id),
  FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_kv_course_access_user_id
  ON kv_course_access(user_id);
