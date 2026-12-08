CREATE TABLE IF NOT EXISTS kv_course_test_passes (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  verified_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course_id),
  FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);
