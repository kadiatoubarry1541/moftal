// Argent encaissé en plusieurs fois (frais scolaires, factures, honoraires).
// La fiche ne garde que le total déjà payé et une seule date : le rapport du
// mois rangeait donc TOUT le total dans le mois du dernier versement. Chaque
// versement est maintenant noté avec sa propre date.
import { sequelize } from '../config/database.js';

let tablePrete = null;
export const preparerEncaissements = () => (tablePrete ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS gestion_encaissements (
    id          SERIAL PRIMARY KEY,
    tenant_code VARCHAR(50) NOT NULL,
    source      VARCHAR(40) NOT NULL,
    source_id   INTEGER NOT NULL,
    montant     NUMERIC(15,2) NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS gestion_encaissements_source ON gestion_encaissements (tenant_code, source, source_id);
`).catch((e) => { tablePrete = null; throw e; }));

/**
 * Note la différence entre l'ancien et le nouveau total payé. Au premier
 * versement noté, ce qui était déjà payé est repris à son ancienne date.
 * À appeler dans la transaction qui change la fiche (ligne verrouillée).
 */
export async function noterEncaissement(transaction, { code, source, id, avant, dateAvant, apres }) {
  const ancien = +avant || 0;
  const ecart = (+apres || 0) - ancien;
  const inserer = (montant, date) => sequelize.query(
    `INSERT INTO gestion_encaissements (tenant_code, source, source_id, montant, created_at)
     VALUES (:code, :source, :id, :montant, COALESCE(CAST(:date AS TIMESTAMPTZ), NOW()))`,
    { replacements: { code, source, id, montant, date: date || null }, transaction }
  );
  if (ancien > 0) {
    const [deja] = await sequelize.query(
      `SELECT 1 AS ok FROM gestion_encaissements WHERE tenant_code=:code AND source=:source AND source_id=:id LIMIT 1`,
      { replacements: { code, source, id }, type: sequelize.QueryTypes.SELECT, transaction }
    );
    if (!deja) await inserer(ancien, dateAvant);
  }
  if (ecart) await inserer(ecart, null);
}

/** Source pour le rapport du mois : versements notés + anciennes fiches (une seule date). */
export const tableEncaissements = (source, dateAncienne) => `(
  SELECT e.tenant_code, e.montant, e.created_at AS date_encaisse
    FROM gestion_encaissements e JOIN ${source} f ON f.id = e.source_id AND f.tenant_code = e.tenant_code
   WHERE e.source = '${source}'
  UNION ALL
  SELECT f.tenant_code, f.montant_paye, CAST(${dateAncienne} AS TIMESTAMPTZ)
    FROM ${source} f
   WHERE f.montant_paye > 0 AND NOT EXISTS (
     SELECT 1 FROM gestion_encaissements e WHERE e.source = '${source}' AND e.source_id = f.id AND e.tenant_code = f.tenant_code)
) encaisse`;
