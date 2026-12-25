// Lancement officiel de Moftal : règles décidées par la propriétaire.
//  - Janvier 2027 est le premier mois ; les 3 mois d'essai gratuit ne commencent
//    jamais avant (essai complet jusqu'au 1er avril 2027 pour les comptes déjà créés).
//  - Les professionnels inscrits avant le lancement sont des testeurs : jamais
//    bloqués automatiquement. Seul l'admin peut suspendre leur compte.
//  - Les vendeurs Échange (moftal_vendor) ont leurs propres règles : pas concernés.
import { sequelize } from '../config/database.js';

export const DATE_LANCEMENT = new Date('2027-01-01T00:00:00Z'); // minuit à Conakry
export const MOIS_ESSAI = 3;

/** Fin des 3 mois gratuits d'un compte approuvé à cette date. */
export function finEssaiGratuit(depuis = new Date()) {
  const fin = new Date(Math.max(new Date(depuis).getTime(), DATE_LANCEMENT.getTime()));
  fin.setUTCMonth(fin.getUTCMonth() + MOIS_ESSAI);
  return fin;
}

/** Compte professionnel créé avant le lancement : jamais bloqué automatiquement. */
export function estTesteur(compte) {
  const cree = compte?.created_at || compte?.createdAt;
  return !!cree && compte.type !== 'moftal_vendor' && new Date(cree) < DATE_LANCEMENT;
}

/**
 * Compteur remis à zéro pour les testeurs, UNE seule fois (registre en base) :
 * comptes actifs, essai jusqu'à 3 mois après le lancement. Une période payée plus
 * longue est gardée, et un compte suspendu par l'admin (il en a reçu la
 * notification) reste suspendu.
 */
export async function relancerCompteurTesteurs() {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(
      'CREATE TABLE IF NOT EXISTS taches_quotidiennes (nom VARCHAR(50) NOT NULL, jour DATE NOT NULL, PRIMARY KEY (nom, jour))',
      { transaction }
    );
    const [premiere] = await sequelize.query(
      `INSERT INTO taches_quotidiennes (nom, jour) VALUES ('compteur_lancement', '2027-01-01') ON CONFLICT DO NOTHING RETURNING nom`,
      { transaction }
    );
    if (!premiere.length) return 0;
    const [comptes] = await sequelize.query(
      `UPDATE professional_accounts pa
          SET subscription_status = CASE
                WHEN pa.subscription_status = 'blocked' AND EXISTS (
                  SELECT 1 FROM notifications n WHERE n.type = 'subscription_blocked' AND n.related_id::text = pa.id::text
                ) THEN pa.subscription_status ELSE 'active' END,
              is_trial = CASE WHEN pa.subscription_valid_until > :fin THEN pa.is_trial ELSE true END,
              subscription_valid_until = GREATEST(pa.subscription_valid_until, :fin),
              updated_at = NOW()
        WHERE pa.status = 'approved' AND pa.type <> 'moftal_vendor' AND pa.created_at < :lancement
        RETURNING pa.id`,
      { replacements: { fin: finEssaiGratuit(DATE_LANCEMENT), lancement: DATE_LANCEMENT }, transaction }
    );
    console.log(`✅ Lancement : compteur remis à zéro pour ${comptes.length} compte(s) testeur(s)`);
    return comptes.length;
  });
}
