// Mesure d'audience : seulement des totaux par jour et par page, aucune personne.
export const appliquer = (q) => q(`CREATE TABLE IF NOT EXISTS audience_jours (
  jour DATE NOT NULL,
  page VARCHAR(80) NOT NULL,
  vues INTEGER NOT NULL DEFAULT 0,
  visiteurs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, page))`);

export const annuler = (q) => q('DROP TABLE IF EXISTS audience_jours');
