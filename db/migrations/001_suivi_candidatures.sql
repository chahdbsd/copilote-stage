-- Suivi des candidatures : on ajoute des colonnes, aucune donnée n'est effacée.
-- Les offres déjà enregistrées passent au statut « à postuler ».
ALTER TABLE offers
  ADD COLUMN missions     TEXT NOT NULL DEFAULT '',
  ADD COLUMN technologies TEXT NOT NULL DEFAULT '',
  ADD COLUMN tools        TEXT NOT NULL DEFAULT '',
  ADD COLUMN start_date   DATE,
  ADD COLUMN duration     TEXT NOT NULL DEFAULT '',
  ADD COLUMN notes        TEXT NOT NULL DEFAULT '',
  ADD COLUMN status       TEXT NOT NULL DEFAULT 'a_postuler'
    CONSTRAINT offers_status_check
    CHECK (status IN ('a_postuler', 'postule', 'entretien', 'refuse', 'accepte')),
  ADD COLUMN applied_at   DATE;
