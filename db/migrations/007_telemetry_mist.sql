-- Profile kinds (VeloCloud, Juniper Mist), fast telemetry, raw API snapshots and physical members of a logical device (virtual chassis / stack).
ALTER TABLE fetch_profile
  ADD COLUMN kind text NOT NULL DEFAULT 'velocloud' CHECK (kind IN ('velocloud','mist')),
  ADD COLUMN settings jsonb NOT NULL DEFAULT '{}',            -- mist: {"verify_tls":false,"ca_cert":"C:\\path.crt"}
  ADD COLUMN telemetry_sec int NOT NULL DEFAULT 0 CHECK (telemetry_sec = 0 OR telemetry_sec >= 5),
  ADD COLUMN telemetry_limit int NOT NULL DEFAULT 10 CHECK (telemetry_limit BETWEEN 1 AND 100),
  ADD COLUMN watch text NOT NULL DEFAULT '',                  -- comma separated names or ids; empty = the first connected ones
  ADD COLUMN telemetry_status text, ADD COLUMN telemetry_at timestamptz;

CREATE TABLE telemetry (        -- one row per device, per kind, per sample
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  ts timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,           -- status | links | talkers | apps | flows | ports | health | ...
  data jsonb NOT NULL           -- {"metrics":{flattened numbers},"items":[...rows like top talkers or ports]}
);
CREATE INDEX telemetry_device_kind_ts ON telemetry (device_id, kind, ts DESC);
CREATE INDEX telemetry_ts ON telemetry (ts);

CREATE TABLE api_snapshot (     -- the latest raw answer of every API call, for troubleshooting and new ideas
  profile_id int NOT NULL REFERENCES fetch_profile(id) ON DELETE CASCADE,
  device_id int REFERENCES device(id) ON DELETE CASCADE,
  endpoint text NOT NULL, http_status int, ts timestamptz NOT NULL DEFAULT now(), payload jsonb,
  UNIQUE NULLS NOT DISTINCT (profile_id, device_id, endpoint)
);

CREATE TABLE device_member (    -- the physical boxes behind one logical device (virtual chassis, stack)
  device_id int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  position int, serial text NOT NULL DEFAULT '', mac text NOT NULL DEFAULT '', model text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT '', state text NOT NULL DEFAULT '', version text NOT NULL DEFAULT '', extra jsonb,
  seen timestamptz NOT NULL DEFAULT now(), UNIQUE (device_id, serial, mac)
);

INSERT INTO app_setting (key, value, updated_by) VALUES ('telemetry_days', '30', 'system') ON CONFLICT DO NOTHING;
