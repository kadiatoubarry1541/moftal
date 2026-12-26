// Lancement officiel de Moftal : règles décidées par la propriétaire.
//  - Janvier 2027 est le premier mois ; les 3 mois d'essai gratuit ne commencent
//    jamais avant (essai complet jusqu'au 1er avril 2027 pour les comptes déjà créés).
//  - Les professionnels inscrits avant le lancement sont des testeurs : leur
//    compteur repart à zéro. Aucun compte n'est bloqué par le code : seul l'admin
//    peut suspendre (voir middleware/gestionAccessGuard.js pour un abonnement non payé).
//  - Les vendeurs Échange (moftal_vendor) suivent les mêmes règles.
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';

export const DATE_LANCEMENT = new Date('2027-01-01T00:00:00Z'); // minuit à Conakry
export const MOIS_ESSAI = 3;

/** Fin des 3 mois gratuits d'un compte approuvé à cette date. */
export function finEssaiGratuit(depuis = new Date()) {
  const fin = new Date(Math.max(new Date(depuis).getTime(), DATE_LANCEMENT.getTime()));
  fin.setUTCMonth(fin.getUTCMonth() + MOIS_ESSAI);
  return fin;
}

/**
 * Compteur remis à zéro pour les testeurs, UNE seule fois (registre en base) :
 * comptes actifs, essai jusqu'à 3 mois après le lancement. Une période payée plus
 * longue est gardée, et un compte suspendu par l'admin (il en a reçu la
 * notification) reste suspendu.
 *
 * Compte par compte, le registre en dernier : si la base refuse une étape, rien
 * n'est noté comme fait et tout reprend au prochain essai sans rien abîmer.
 */
const TACHE = 'compteur_lancement_2027';
export async function relancerCompteurTesteurs() {
  const { default: ProfessionalAccount } = await import('../models/ProfessionalAccount.js');
  const { default: Notification } = await import('../models/Notification.js');
  await sequelize.query('CREATE TABLE IF NOT EXISTS taches_quotidiennes (nom VARCHAR(50) NOT NULL, jour DATE NOT NULL, PRIMARY KEY (nom, jour))');
  const [faite] = await sequelize.query('SELECT 1 FROM taches_quotidiennes WHERE nom = :nom', { replacements: { nom: TACHE } });
  if (faite.length) return 0;

  const fin = finEssaiGratuit(DATE_LANCEMENT);
  const comptes = await ProfessionalAccount.findAll({ where: { status: 'approved', created_at: { [Op.lt]: DATE_LANCEMENT } } });
  const suspendus = new Set((await Notification.findAll({ where: { type: 'subscription_blocked' }, attributes: ['relatedId'] })).map((n) => String(n.relatedId)));
  for (const compte of comptes) {
    const maj = {};
    if (compte.subscriptionStatus !== 'blocked' || !suspendus.has(String(compte.id))) maj.subscriptionStatus = 'active';
    if (!compte.subscriptionValidUntil || new Date(compte.subscriptionValidUntil) <= fin) Object.assign(maj, { subscriptionValidUntil: fin, isTrial: true });
    // Seulement ces champs : une ancienne fiche incomplète ne bloque pas les autres
    await ProfessionalAccount.update(maj, { where: { id: compte.id }, validate: false });
  }
  await sequelize.query("INSERT INTO taches_quotidiennes (nom, jour) VALUES (:nom, '2027-01-01') ON CONFLICT DO NOTHING", { replacements: { nom: TACHE } });
  console.log(`✅ Lancement : compteur remis à zéro pour ${comptes.length} compte(s) testeur(s)`);
  return comptes.length;
}
