CREATE TABLE offers (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company    TEXT NOT NULL,
  title      TEXT NOT NULL,
  city       TEXT NOT NULL DEFAULT '',
  url        TEXT,
  -- Entreprise, intitulé et ville simplifiés par l'API : repère les doublons.
  dedup_key  TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
