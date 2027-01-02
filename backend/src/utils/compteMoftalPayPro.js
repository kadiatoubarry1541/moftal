// Compte pro dont le Moftal Pay Pro est affiché, crédité par les dépôts et
// débité par les retraits : toujours le même (avant, un propriétaire de
// plusieurs comptes voyait un compte et en créditait un autre).
import { Op } from 'sequelize';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';

// Moftal Pay Pro : tous les secteurs en formule Visibilité + Gestion Interne
// (jamais la formule Visibilité + Rendez-vous) — CLAUDE.md, règle 1.
export const formuleAvecMoftalPay = (planType) => planType !== 'visibility';

/**
 * Comptes qui peuvent voir et retirer leur argent : la formule avec Moftal Pay, les
 * vendeurs de l'Échange (payés par Moftal, quelle que soit leur formule), et tout
 * compte qui a encore de l'argent (formule changée) : jamais d'argent bloqué.
 */
export async function avecAccesMoftalPay(comptes) {
  const ouvert = (c) => formuleAvecMoftalPay(c.planType) || c.type === 'moftal_vendor';
  const autres = comptes.filter((c) => !ouvert(c)).map((c) => c.id);
  const payes = autres.length
    ? new Set((await ProfessionalWallet.findAll({ where: { proAccountId: autres, solde: { [Op.gt]: 0 } } })).map((w) => String(w.proAccountId)))
    : new Set();
  return comptes.filter((c) => ouvert(c) || payes.has(String(c.id)));
}

/** Tous les comptes du propriétaire qui ont Moftal Pay, le plus ancien d'abord. */
export async function comptesMoftalPayPro(ownerNumeroH) {
  if (!ownerNumeroH) return [];
  return avecAccesMoftalPay(await ProfessionalAccount.findAll({
    where: {
      ownerNumeroH,
      status: 'approved',
      isActive: true,
    },
    order: [['created_at', 'ASC']],
  }));
}

/** Le compte demandé (proAccountId), sinon le plus ancien. null si aucun. */
export async function compteMoftalPayPro(ownerNumeroH, proAccountId = null) {
  const comptes = await comptesMoftalPayPro(ownerNumeroH);
  if (proAccountId) return comptes.find((c) => String(c.id) === String(proAccountId)) || null;
  return comptes[0] || null;
}
