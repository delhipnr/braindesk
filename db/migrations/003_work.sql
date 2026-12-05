ALTER TABLE "user" ADD COLUMN must_reset boolean NOT NULL DEFAULT false;
-- Accounts so far were created by the local bootstrap or an administrator.
UPDATE "user" SET "emailVerified" = true;

CREATE TABLE access_request (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL, team text NOT NULL, email text NOT NULL, reason text NOT NULL, requested_level text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  decided_by text, decided_at timestamptz, role text, decline_reason text,
  user_id text REFERENCES "user"(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_pending_request ON access_request (lower(email)) WHERE status = 'pending';
CREATE TABLE auth_link (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('activate','reset','recovery')),
  expires_at timestamptz NOT NULL, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mail_log (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id text, to_email text NOT NULL, subject text NOT NULL,
  status text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE node (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('organization','region','country','site')),
  parent_id int REFERENCES node(id),
  name text NOT NULL, code text, city text, state text,
  UNIQUE NULLS NOT DISTINCT (parent_id, name)
);
CREATE UNIQUE INDEX node_code ON node (lower(code)) WHERE code IS NOT NULL;
CREATE TABLE user_scope (
  user_id text REFERENCES "user"(id) ON DELETE CASCADE,
  node_id int REFERENCES node(id), PRIMARY KEY (user_id, node_id)
);
CREATE TABLE device (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id int NOT NULL REFERENCES node(id),
  hostname text NOT NULL, vendor text NOT NULL, family text NOT NULL, os text NOT NULL, version text NOT NULL,
  observed_at timestamptz, UNIQUE (site_id, hostname)
);
CREATE TABLE device_observation (
  device_id int NOT NULL REFERENCES device(id),
  vendor text NOT NULL, family text NOT NULL, os text NOT NULL, version text NOT NULL,
  observed_at timestamptz NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, observed_at, vendor, family, os, version)
);

CREATE TABLE release (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vendor text NOT NULL, family text NOT NULL, os text NOT NULL, version text NOT NULL,
  end_engineering date, end_support date, end_life date, -- NULL = unknown
  source text, verified date,
  UNIQUE (vendor, family, os, version)
);
CREATE TABLE policy (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_id int NOT NULL REFERENCES release(id),
  status text NOT NULL CHECK (status IN ('recommended','approved','test','retired')),
  effective date NOT NULL, actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pilot (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_id int NOT NULL REFERENCES release(id),
  site_id int REFERENCES node(id), device_id int REFERENCES device(id),
  CHECK ((site_id IS NULL) <> (device_id IS NULL))
);

CREATE TABLE work_item (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'observation' CHECK (kind IN ('observation','task','process_gap','damage')),
  source text NOT NULL DEFAULT 'capture',
  site_id int REFERENCES node(id), device_id int REFERENCES device(id),
  owner_id text REFERENCES "user"(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  next_action text, due_at timestamptz, impact text,
  parent_id int REFERENCES work_item(id),
  resolution text, resolved_by text, resolved_at timestamptz,
  event_key text UNIQUE,
  custom jsonb NOT NULL DEFAULT '{}',
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE work_history (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id int NOT NULL REFERENCES work_item(id),
  at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, note text NOT NULL
);
CREATE TABLE work_evidence (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id int NOT NULL REFERENCES work_item(id),
  note text NOT NULL, added_by text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE work_device (
  item_id int REFERENCES work_item(id), device_id int REFERENCES device(id), PRIMARY KEY (item_id, device_id)
);

CREATE TABLE custom_field (
  key text PRIMARY KEY, label text NOT NULL,
  type text NOT NULL CHECK (type IN ('text','number','date','select')),
  options text[] NOT NULL DEFAULT '{}', hidden boolean NOT NULL DEFAULT false
);
CREATE TABLE saved_view (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id), name text NOT NULL, UNIQUE (owner_id, name)
);
CREATE TABLE view_version (
  view_id int NOT NULL REFERENCES saved_view(id), version int NOT NULL,
  definition jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (view_id, version)
);
