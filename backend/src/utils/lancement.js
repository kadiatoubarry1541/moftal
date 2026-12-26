// Lancement officiel de Moftal : règles décidées par la propriétaire.
//  - Janvier 2027 est le premier mois ; les 3 mois d'essai gratuit ne commencent
//    jamais avant (essai complet jusqu'au 1er avril 2027 pour les comptes déjà créés).
//  - Les professionnels inscrits avant le lancement sont des testeurs : leur
//    compteur repart à zéro. Aucun compte n'est bloqué par le code : seul l'admin
//    peut suspendre (voir middleware/gestionAccessGuard.js pour un abonnement non payé).
//  - Les vendeurs Échange (moftal_vendor) suivent les mêmes règles.
import { Op } from 'sequelize';

export const DATE_LANCEMENT = new Date('2027-01-01T00:00:00Z'); // minuit à Conakry
export const MOIS_ESSAI = 3;

/** Fin des 3 mois gratuits d'un compte approuvé à cette date. */
export function finEssaiGratuit(depuis = new Date()) {
  const fin = new Date(Math.max(new Date(depuis).getTime(), DATE_LANCEMENT.getTime()));
  fin.setUTCMonth(fin.getUTCMonth() + MOIS_ESSAI);
  return fin;
}

/** Résultat du dernier passage, visible dans /api/health : si la base refuse, on sait pourquoi. */
export const etatCompteur = { termine: false, comptes: 0, refus: null };

/**
 * Compteur remis à zéro pour les testeurs : essai gratuit jusqu'à 3 mois après le
 * lancement. Une période payée plus longue est gardée, et un compte suspendu par
 * l'admin (il en a reçu la notification) reste suspendu.
 *
 * Aucun registre : seuls les comptes dont la date est encore trop courte sont
 * touchés, donc repasser ne change rien. Chaque compte est traité seul, et le
 * statut puis la date : un refus de la base n'empêche jamais le reste.
 */
export async function relancerCompteurTesteurs() {
  const { default: ProfessionalAccount } = await import('../models/ProfessionalAccount.js');
  const { default: Notification } = await import('../models/Notification.js');
  const fin = finEssaiGratuit(DATE_LANCEMENT);
  let refus = null;
  // Code de l'erreur seulement : jamais de donnée d'un compte
  const noter = (etape) => (e) => {
    refus ||= `${etape} ${e?.parent?.code || e?.name || 'inconnu'}`;
    console.error(`❌ Compteur des testeurs (${etape}) :`, e.message);
    return null;
  };
  const comptes = await ProfessionalAccount.findAll({
    attributes: ['id', 'subscriptionStatus'],
    where: {
      status: 'approved', created_at: { [Op.lt]: DATE_LANCEMENT },
      subscriptionValidUntil: { [Op.or]: [null, { [Op.lt]: fin }] },
    },
  }).catch(noter('lecture'));
  let faits = 0;
  if (comptes?.length) {
    const suspensions = await Notification.findAll({ where: { type: 'subscription_blocked' }, attributes: ['relatedId'] }).catch(noter('suspensions'));
    const suspendus = suspensions && new Set(suspensions.map((n) => String(n.relatedId)));
    for (const { id, subscriptionStatus } of comptes) {
      const ecrire = (maj, etape) => ProfessionalAccount.update(maj, { where: { id }, validate: false }).catch(noter(etape));
      // Dans le doute (liste des suspensions illisible), un compte bloqué le reste
      const suspendu = subscriptionStatus === 'blocked' && (!suspendus || suspendus.has(String(id)));
      if (!suspendu && subscriptionStatus !== 'active') await ecrire({ subscriptionStatus: 'active' }, 'statut');
      if (await ecrire({ subscriptionValidUntil: fin, isTrial: true }, 'date')) faits++;
    }
    console.log(`✅ Lancement : compteur remis à zéro pour ${faits} compte(s) testeur(s) sur ${comptes.length}`);
  }
  Object.assign(etatCompteur, { termine: !refus, comptes: etatCompteur.comptes + faits, refus });
  return faits;
}

/** Au démarrage, puis chaque heure tant que la base refuse (jamais bloquant). */
export async function suivreCompteurTesteurs() {
  await relancerCompteurTesteurs().catch((e) => { etatCompteur.refus = e?.name || 'inconnu'; console.error('❌ Compteur des testeurs :', e.message); });
  if (!etatCompteur.termine) setTimeout(suivreCompteurTesteurs, 60 * 60 * 1000).unref();
}
