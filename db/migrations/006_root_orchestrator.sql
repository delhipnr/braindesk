-- Root role, app settings (logo), orchestrator profiles and discovered edges.
DO $$ DECLARE c text; BEGIN
  SELECT conname INTO c FROM pg_constraint WHERE conrelid = '"user"'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%role%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE "user" DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE "user" ADD CONSTRAINT user_role_check CHECK (role IN ('root','administrator','standard','auditor','readonly'));

CREATE TABLE app_setting (
  key text PRIMARY KEY, value text NOT NULL, updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fetch_profile ( -- one VeloCloud Orchestrator login; the password is stored encrypted
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE, url text NOT NULL, username text NOT NULL, password_enc text NOT NULL,
  interval_min int NOT NULL DEFAULT 30 CHECK (interval_min >= 5),
  enabled boolean NOT NULL DEFAULT true,
  next_run timestamptz NOT NULL DEFAULT now(), last_run timestamptz,
  running boolean NOT NULL DEFAULT false, last_status text, last_message text, edge_count int NOT NULL DEFAULT 0,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE device ADD COLUMN source text, ADD COLUMN external_key text UNIQUE, ADD COLUMN last_seen timestamptz, ADD COLUMN extra jsonb;
CREATE TABLE device_address (
  device_id int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  interface text NOT NULL DEFAULT '', role text NOT NULL DEFAULT '', addressing text NOT NULL DEFAULT '', ip text NOT NULL DEFAULT '',
  netmask text NOT NULL DEFAULT '', gateway text NOT NULL DEFAULT '', segment text NOT NULL DEFAULT '', overlay text NOT NULL DEFAULT '',
  wan_name text NOT NULL DEFAULT '', profile text NOT NULL DEFAULT ''
);
CREATE INDEX device_address_device ON device_address (device_id);
