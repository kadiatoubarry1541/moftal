// Ajoute la route « Modifier » (PUT /:tenantCode/<ressource>/:id) aux gestions
// internes qui ne permettaient que d'ajouter ou de supprimer. Seules les
// colonnes listées peuvent être modifiées, et uniquement pour l'établissement
// (tenant_code) de l'utilisateur. Un champ laissé vide devient NULL (évite les
// erreurs sur les dates et les nombres).
import { sequelize } from '../config/database.js';

//
// Options d'une ressource :
//  - obligatoires : champs qu'on ne peut pas vider (sinon refus, en nommant le champ) ;
//    par défaut le nom et le titre, plus le contenu d'une annonce
//  - enPlus       : { colonne: 'autre_colonne=…' } calcul à faire quand « colonne » change
const NOMS_CHAMPS = {
  nom: 'le nom', prenom: 'le prénom', role: 'le rôle', titre: 'le titre', contenu: 'le contenu', prix: 'le prix', montant: 'le montant',
  client_nom: 'le nom du client', quantite: 'la quantité', quantite_prevue: 'la quantité prévue', date_rdv: 'la date', date_depart: 'la date de départ',
  immatriculation: "l'immatriculation", lieu_depart: 'le lieu de départ', lieu_arrivee: "le lieu d'arrivée", places_total: 'le nombre de places',
  adresse_collecte: "l'adresse de collecte", adresse_livraison: "l'adresse de livraison", numero: 'le numéro', description: 'la description', nom_mosquee: 'le nom de la mosquée',
};
// Un prix, un stock ou un salaire effacé vaut 0 (vide, les calculs seraient faux)
const ZERO_SI_VIDE = /^(stock|prix|salaire|loyer|charges|caution|cout|honoraires)/;

const parDefaut = (chemin) => ['nom', 'titre', ...(chemin === 'announcements' ? ['contenu'] : [])];

export function ajouterRoutesModifier(router, middlewares, ressources) {
  for (const [chemin, { table, colonnes, verifier, obligatoires = parDefaut(chemin), enPlus = {} }] of Object.entries(ressources)) {
    router.put(`/:tenantCode/${chemin}/:id`, ...middlewares, async (req, res) => {
      try {
        const body = req.body || {};
        const cols = colonnes.filter(c => Object.prototype.hasOwnProperty.call(body, c));
        if (!cols.length) return res.status(400).json({ success: false, message: 'Aucune modification envoyée.' });
        const manque = obligatoires.find(c => cols.includes(c) && !String(body[c] ?? '').trim());
        if (manque) return res.status(400).json({ success: false, message: `Remplissez ${NOMS_CHAMPS[manque] || manque}.` });
        const replacements = { id: req.params.id, code: req.params.tenantCode };
        for (const c of cols) replacements[c] = body[c] === '' || body[c] === undefined || body[c] === null ? (ZERO_SI_VIDE.test(c) ? 0 : null) : body[c];
        // Contrôle propre à la ressource : renvoie le message du refus, ou rien
        const refus = verifier && await verifier(replacements);
        if (refus) return res.status(400).json({ success: false, message: refus });
        const set = [...cols.map(c => `"${c}"=:${c}`), ...cols.map(c => enPlus[c]).filter(Boolean)].join(', ');
        const [rows] = await sequelize.query(
          `UPDATE "${table}" SET ${set} WHERE id=:id AND tenant_code=:code RETURNING *`,
          { replacements }
        );
        if (!rows.length) return res.status(404).json({ success: false, message: 'Élément introuvable.' });
        res.json({ success: true, item: rows[0] });
      } catch (e) {
        res.status(500).json({ success: false, message: e.message });
      }
    });
  }
}

/**
 * Ajoute la route « Supprimer » (DELETE /:tenantCode/<ressource>/:id).
 * `masquer` (ex. 'is_active=false') : la fiche est retirée des listes sans être
 * effacée, pour que l'historique qui la cite reste lisible.
 */
export function ajouterRoutesSupprimer(router, middlewares, ressources) {
  for (const [chemin, { table, masquer, refus }] of Object.entries(ressources)) {
    router.delete(`/:tenantCode/${chemin}/:id`, ...middlewares, async (req, res) => {
      try {
        const replacements = { id: req.params.id, code: req.params.tenantCode };
        const non = refus && await refus(replacements);
        if (non) return res.status(400).json({ success: false, message: non });
        const [rows] = await sequelize.query(
          masquer
            ? `UPDATE "${table}" SET ${masquer} WHERE id=:id AND tenant_code=:code RETURNING id`
            : `DELETE FROM "${table}" WHERE id=:id AND tenant_code=:code RETURNING id`,
          { replacements }
        );
        if (!rows.length) return res.status(404).json({ success: false, message: 'Élément introuvable.' });
        res.json({ success: true });
      } catch (e) {
        res.status(500).json({ success: false, message: e.message });
      }
    });
  }
}
