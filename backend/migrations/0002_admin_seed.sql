-- Création du compte Super Admin (G7C7P7R7E7F7 7) et Sous-Admin (G0C0P0R0E0F0 0)
-- Aucun mot de passe : « ! » ne correspond à rien, la connexion est impossible.
-- Pour en mettre un : ADMIN_PASSWORD=… node backend/scripts/setup-local.mjs

INSERT OR IGNORE INTO users (
  numero_h, password, type, role, is_active, is_verified,
  prenom, nom_famille, genre, generation,
  created_at, updated_at
) VALUES
  (
    'G7C7P7R7E7F7 7',
    '!',
    'vivant', 'admin', 1, 1,
    'Super', 'Admin', 'MASCULIN', 'G7',
    datetime('now'), datetime('now')
  ),
  (
    'G0C0P0R0E0F0 0',
    '!',
    'vivant', 'admin', 1, 1,
    'Admin', 'Principal', 'MASCULIN', 'G0',
    datetime('now'), datetime('now')
  );
