ALTER TABLE node ADD COLUMN address text;
ALTER TABLE device ALTER COLUMN site_id DROP NOT NULL; -- NULL = discovered profile, no site yet
ALTER TABLE device DROP CONSTRAINT device_site_id_hostname_key;
ALTER TABLE device ADD CONSTRAINT device_site_hostname UNIQUE NULLS NOT DISTINCT (site_id, hostname);
ALTER TABLE device ALTER COLUMN vendor SET DEFAULT '', ALTER COLUMN family SET DEFAULT '', ALTER COLUMN os SET DEFAULT '', ALTER COLUMN version SET DEFAULT '';
ALTER TABLE device ADD COLUMN category text NOT NULL DEFAULT 'Other', ADD COLUMN model text NOT NULL DEFAULT '',
  ADD COLUMN serial text NOT NULL DEFAULT '', ADD COLUMN ip text NOT NULL DEFAULT '';
CREATE TABLE site_diagram (
  site_id int PRIMARY KEY REFERENCES node(id),
  data jsonb NOT NULL, updated_on date NOT NULL, saved_by text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now()
);
