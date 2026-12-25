/**
 * Montants et quantités des gestions internes (/api/<secteur>-mgmt) :
 * « 5 000 » ou « 5 000 GNF » devient 5000 ; un texte ou un nombre négatif est
 * refusé avec un message clair. Avant, une quantité négative faisait monter le
 * stock, une dépense négative faisait monter le bénéfice, et un montant
 * illisible faussait tous les totaux.
 * « delta » (ajustement de stock, + ou −) n'est volontairement pas dans la liste.
 */
const CHAMPS = {
  montant: 'Montant', montant_paye: 'Montant payé', montant_recu: 'Montant reçu', montant_total: 'Montant total',
  versement: 'Versement', total: 'Total', sous_total: 'Sous-total', remise: 'Remise', budget: 'Budget',
  prix: 'Prix', prix_achat: "Prix d'achat", prix_vente: 'Prix de vente', prix_base: 'Prix', prix_detail: 'Prix de détail',
  prix_gros: 'Prix de gros', prix_unitaire: 'Prix unitaire', salaire: 'Salaire', honoraires: 'Honoraires', hourly_rate: 'Tarif horaire',
  loyer: 'Loyer', loyer_mensuel: 'Loyer', caution: 'Caution', charges: 'Charges', cout_estime: 'Coût estimé', cout_reel: 'Coût réel',
  quantite: 'Quantité', quantite_min: 'Quantité minimale', quantite_prevue: 'Quantité prévue', quantite_produite: 'Quantité produite',
  quantite_deduite: 'Quantité', stock: 'Stock', stock_min: 'Stock minimal', capacite: 'Capacité', places: 'Places',
  places_total: 'Places', nb_pieces: 'Nombre de pièces', surface: 'Surface', poids: 'Poids', duree_min: 'Durée',
  coefficient: 'Coefficient', note_max: 'Note maximale', experience: 'Expérience',
};
const LISTES = ['items', 'lignes', 'products', 'stock_movements'];

/** Nombre lu dans un texte (« 5 000 GNF » → 5000), ou NaN s'il est illisible. */
export function lireNombre(valeur) {
  if (typeof valeur === 'number') return valeur;
  if (typeof valeur !== 'string') return NaN;
  const t = valeur.replace(/[\s\u00a0\u202f]/g, '').replace(/(GNF|FG)$/i, '').replace(/^(-?\d+),(\d+)$/, '$1.$2');
  return t === '' ? NaN : Number(t);
}

/** Corrige l'objet sur place ; renvoie le message de refus, ou null. */
export function normaliserNombres(corps) {
  if (!corps || typeof corps !== 'object') return null;
  for (const [cle, nom] of Object.entries(CHAMPS)) {
    if (!Object.prototype.hasOwnProperty.call(corps, cle)) continue;
    const v = corps[cle];
    if (v === null || v === undefined || v === '') continue;
    const n = lireNombre(v);
    if (!Number.isFinite(n)) return `${nom} : écrivez un nombre.`;
    if (n < 0) return `${nom} : le nombre ne peut pas être négatif.`;
    corps[cle] = n;
  }
  for (const cle of LISTES) {
    if (!Array.isArray(corps[cle])) continue;
    for (const element of corps[cle]) {
      const refus = normaliserNombres(element);
      if (refus) return refus;
    }
  }
  return null;
}

export function nombresGestion(req, res, next) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const refus = normaliserNombres(req.body);
  if (refus) return res.status(400).json({ success: false, message: refus });
  next();
}
