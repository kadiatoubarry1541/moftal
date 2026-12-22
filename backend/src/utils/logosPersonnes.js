import Logo from '../models/Logo.js';
import UserLogo from '../models/UserLogo.js';

export const MAX_LOGOS = 3;

/** Logos donnés par l'admin à plusieurs personnes, en une seule requête :
 *  Map(NuméroH → [{ id, icon, name, color }]), les plus récents d'abord. */
export async function logosDesPersonnes(numeros) {
  const uniques = [...new Set(numeros.filter(Boolean))];
  const parPersonne = new Map();
  if (!uniques.length) return parPersonne;
  const lignes = await UserLogo.findAll({
    where: { numeroH: uniques },
    include: [{ model: Logo, as: 'logo', where: { isActive: true }, required: true, attributes: ['id', 'icon', 'name', 'color'] }],
    order: [['assignedAt', 'DESC']],
  });
  for (const { numeroH, logo } of lignes) {
    const liste = parPersonne.get(numeroH) || [];
    if (liste.length < MAX_LOGOS) liste.push({ id: logo.id, icon: logo.icon, name: logo.name, color: logo.color });
    parPersonne.set(numeroH, liste);
  }
  return parPersonne;
}
