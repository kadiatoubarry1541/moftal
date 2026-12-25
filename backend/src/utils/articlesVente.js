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
