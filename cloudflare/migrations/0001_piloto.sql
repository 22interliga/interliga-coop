CREATE TABLE tenants (id TEXT PRIMARY KEY);
CREATE TABLE users (
  name TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants(id),
  role TEXT NOT NULL CHECK(role IN ('motorista','proprietario','fiscal','operacao','presidente','tv')),
  digest TEXT NOT NULL
);
CREATE TABLE vehicles (
  tenant TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, owner TEXT NOT NULL REFERENCES users(name),
  slot INTEGER NOT NULL UNIQUE CHECK(slot BETWEEN 1 AND 3), available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0,1)),
  PRIMARY KEY(tenant,id)
);
CREATE TABLE shifts (
  id TEXT PRIMARY KEY, tenant TEXT NOT NULL, vehicle TEXT NOT NULL, driver TEXT NOT NULL REFERENCES users(name),
  start INTEGER NOT NULL, end INTEGER NOT NULL, ended INTEGER, direction TEXT, expected INTEGER,
  nearLat REAL, nearLon REAL, tripStart INTEGER, tripEnd INTEGER,
  FOREIGN KEY(tenant,vehicle) REFERENCES vehicles(tenant,id)
);
CREATE INDEX shifts_tenant ON shifts(tenant,vehicle,driver,start,end);
CREATE TABLE sessions (digest TEXT PRIMARY KEY, name TEXT NOT NULL REFERENCES users(name), expiry INTEGER NOT NULL);
CREATE INDEX sessions_expiry ON sessions(expiry);
CREATE TABLE budget (
  utcDay TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3), samples INTEGER NOT NULL,
  PRIMARY KEY(utcDay,slot)
);
CREATE TABLE samples (
  id TEXT NOT NULL, shift TEXT NOT NULL REFERENCES shifts(id), tenant TEXT NOT NULL, vehicle TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3), utcDay TEXT NOT NULL, captured INTEGER NOT NULL, received INTEGER NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL, accuracy REAL NOT NULL, speed REAL,
  PRIMARY KEY(shift,id)
);
CREATE INDEX samples_vehicle ON samples(tenant,vehicle,captured DESC);
CREATE INDEX samples_received ON samples(received);
CREATE TRIGGER cap_samples BEFORE INSERT ON samples
WHEN (SELECT samples FROM budget WHERE utcDay=NEW.utcDay AND slot=NEW.slot)>=3000
AND NOT EXISTS (SELECT 1 FROM samples WHERE shift=NEW.shift AND id=NEW.id)
BEGIN SELECT RAISE(ABORT,'GPS_DAILY_LIMIT'); END;
CREATE TRIGGER count_samples AFTER INSERT ON samples
BEGIN
  INSERT INTO budget(utcDay,slot,samples) VALUES(NEW.utcDay,NEW.slot,1)
  ON CONFLICT(utcDay,slot) DO UPDATE SET samples=samples+1;
END;
