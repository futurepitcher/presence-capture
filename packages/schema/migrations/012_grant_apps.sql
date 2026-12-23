-- 012: a grant can be limited to some apps, or kept from some (RFC 0037, grants by app)
--
-- Both hold source_app values (a bundle id, on a Mac), compared without regard
-- to ASCII case. A grant issued before this reads what it always did: every app,
-- none hidden.

ALTER TABLE grant_record ADD COLUMN apps TEXT NOT NULL DEFAULT '["*"]'       -- JSON array; '*' means any app, or none known
  CHECK (json_type(apps) = 'array');
ALTER TABLE grant_record ADD COLUMN hidden_apps TEXT NOT NULL DEFAULT '[]'   -- JSON array; wins over apps
  CHECK (json_type(hidden_apps) = 'array');
