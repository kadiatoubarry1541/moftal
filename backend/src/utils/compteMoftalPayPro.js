// Compte pro dont le Moftal Pay Pro est affiché, crédité par les dépôts et
// débité par les retraits : toujours le même (avant, un propriétaire de
// plusieurs comptes voyait un compte et en créditait un autre).
import { Op } from 'sequelize';
import ProfessionalAccount from '../models/ProfessionalAccount.js';

// Moftal Pay Pro : tous les secteurs en formule Visibilité + Gestion Interne
// (jamais la formule Visibilité + Rendez-vous) — CLAUDE.md, règle 1.
export const formuleAvecMoftalPay = (planType) => planType !== 'visibility';

/** Tous les comptes du propriétaire qui ont Moftal Pay, le plus ancien d'abord. */
export async function comptesMoftalPayPro(ownerNumeroH) {
  if (!ownerNumeroH) return [];
  return ProfessionalAccount.findAll({
    where: {
      ownerNumeroH,
      status: 'approved',
      isActive: true,
      planType: { [Op.or]: [{ [Op.ne]: 'visibility' }, { [Op.is]: null }] },
    },
    order: [['created_at', 'ASC']],
  });
}

/** Le compte demandé (proAccountId), sinon le plus ancien. null si aucun. */
export async function compteMoftalPayPro(ownerNumeroH, proAccountId = null) {
  const comptes = await comptesMoftalPayPro(ownerNumeroH);
  if (proAccountId) return comptes.find((c) => String(c.id) === String(proAccountId)) || null;
  return comptes[0] || null;
}
