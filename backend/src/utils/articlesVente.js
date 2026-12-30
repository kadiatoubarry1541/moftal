import { sequelize } from '../config/database.js';

/**
 * Articles d'une vente : un prix négatif ou une quantité à zéro ou négative
 * faisait un total faux et AJOUTAIT du stock au lieu d'en retirer.
 * Renvoie le message du refus, ou null si tout est correct.
 */
export function refusArticles(items, champPrix = 'prix_unitaire') {
  if (!Array.isArray(items)) return 'La liste des articles est invalide.';
  for (const article of items) {
    if (!article || typeof article !== 'object') return 'Un article est invalide.';
    const vide = (v) => v === undefined || v === null || v === '';
    const quantite = vide(article.quantite) ? 1 : Number(article.quantite);
    const prix = vide(article[champPrix]) ? 0 : Number(article[champPrix]);
    const nom = String(article.nom || 'article').slice(0, 60);
    if (!Number.isFinite(quantite) || quantite <= 0) return `Quantité invalide pour « ${nom} ».`;
    if (!Number.isFinite(prix) || prix < 0) return `Prix invalide pour « ${nom} ».`;
  }
  return null;
}

/**
 * Sort une quantité du stock d'un produit (jamais sous 0) et renvoie ce qui est
 * VRAIMENT sorti. C'est cette quantité, et non la quantité vendue, qui revient
 * si la vente est annulée : vendre 10 avec 3 en stock puis annuler rendait 10.
 */
export async function sortirDuStock(table, { id, code, quantite }, transaction) {
  const [produit] = await sequelize.query(
    `SELECT stock FROM "${table}" WHERE id=:id AND tenant_code=:code FOR UPDATE`,
    { replacements: { id, code }, type: sequelize.QueryTypes.SELECT, transaction }
  );
  const sorti = produit ? Math.min(+quantite || 0, Math.max(0, +produit.stock || 0)) : 0;
  if (sorti > 0) {
    await sequelize.query(`UPDATE "${table}" SET stock=stock-:sorti WHERE id=:id AND tenant_code=:code`, { replacements: { sorti, id, code }, transaction });
  }
  return sorti;
}
