-- Baseline. App tables start with Section 02.
CREATE TABLE app_info (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_info (key, value) VALUES ('app_name', 'BrainDesk');
