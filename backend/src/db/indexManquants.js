// Index manquants, créés après le démarrage. Sans index sur l'établissement,
// chaque écran d'une gestion relit les lignes de TOUS les établissements : c'est
// invisible au début, et de plus en plus lent à mesure que Moftal grandit.
import { sequelize } from '../../config/database.js';

// Colonnes qui servent à retrouver les lignes d'un établissement ou d'une personne
const COLONNES = [
  'tenant_code', 'numero_h', 'owner_numero_h', 'student_id', 'patient_id', 'sale_id', 'trip_id',
  'classroom_id', 'parent_numero_h', 'child_numero_h', 'to_numero_h', 'fidele_numero_h',
  'member_numero_h', 'connected_numero_h', 'payer_numero_h', 'professional_account_id',
];

/** Crée un index pour chaque colonne ci-dessus qui n'est la première colonne d'aucun index. */
export async function creerIndexManquants() {
  const [manquants] = await sequelize.query(
    `SELECT t.relname AS table, a.attname AS colonne
       FROM pg_class t
       JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
       JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE t.relkind = 'r' AND a.attname IN (:colonnes)
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
           WHERE i.indrelid = t.oid AND i.indkey[0] = a.attnum AND i.indpred IS NULL AND i.indisvalid)
      ORDER BY 1, 2`,
    { replacements: { colonnes: COLONNES } }
  );
  const ordres = manquants.map(({ table, colonne }) =>
    `CREATE INDEX IF NOT EXISTS "${`idx_auto_${table}_${colonne}`.slice(0, 63)}" ON "${table}" ("${colonne}")`);
  // Un NuméroH est comparé sans tenir compte des majuscules
  ordres.push('CREATE INDEX IF NOT EXISTS idx_users_numero_h_min ON users (LOWER(numero_h))');

  let crees = 0;
  for (const ordre of ordres) {
    try { await sequelize.query(ordre); crees += 1; } catch (e) { console.warn('⚠️ Index non créé :', e.message); }
  }
  return crees;
}
