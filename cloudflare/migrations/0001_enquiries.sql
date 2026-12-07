CREATE TABLE IF NOT EXISTS tankbridge_leads (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('buyer','factory')),
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT NOT NULL,
  specs TEXT NOT NULL,
  quantity INTEGER,
  needed_by TEXT NOT NULL,
  notes TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tankbridge_leads_recent ON tankbridge_leads (created_at DESC);
