CREATE TABLE occurrences (
  id TEXT PRIMARY KEY, tenant TEXT NOT NULL, vehicle TEXT NOT NULL, driver TEXT NOT NULL, shift TEXT NOT NULL,
  tripStart INTEGER, direction TEXT, kind TEXT NOT NULL, captured INTEGER NOT NULL, received INTEGER NOT NULL,
  lat REAL, lon REAL, accuracy REAL, note TEXT, review INTEGER NOT NULL DEFAULT 1,
  resolved INTEGER, resolvedBy TEXT, resolution TEXT, resolveKey TEXT
);
CREATE INDEX occurrences_scope ON occurrences(tenant,captured DESC);
CREATE TABLE occurrence_confirmations (
  occurrence TEXT NOT NULL REFERENCES occurrences(id), vehicle TEXT NOT NULL, driver TEXT NOT NULL,
  captured INTEGER NOT NULL, PRIMARY KEY(occurrence,vehicle)
);
