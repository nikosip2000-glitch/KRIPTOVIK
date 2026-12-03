CREATE TABLE IF NOT EXISTS kv_course_progress (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  progress_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course_id),
  FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);