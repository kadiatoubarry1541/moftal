// Liens de famille confirmés entre deux personnes (parent / enfant, grand-parent,
// frère / sœur, conjoint) — pour refuser les liens impossibles (se marier avec sa
// sœur, être son propre père…) et pour savoir qui est de la famille proche.
import { sequelize } from '../config/database.js';

/** Relations confirmées entre a et b (vues depuis a). */
export async function relationsConfirmees(a, b) {
  const vide = { parentDe: false, enfantDe: false, grandParentDe: false, petitEnfantDe: false, frereSoeur: false, conjoint: false };
  if (!a || !b) return vide;
  const [l] = await sequelize.query(`
    WITH liens AS (
      SELECT parent_numero_h AS parent, child_numero_h AS enfant FROM parent_child_links
      WHERE status = 'active' AND is_active = true
    )
    SELECT
      EXISTS (SELECT 1 FROM liens WHERE parent = :a AND enfant = :b) AS "parentDe",
      EXISTS (SELECT 1 FROM liens WHERE parent = :b AND enfant = :a) AS "enfantDe",
      EXISTS (SELECT 1 FROM liens l1 JOIN liens l2 ON l1.enfant = l2.parent WHERE l1.parent = :a AND l2.enfant = :b) AS "grandParentDe",
      EXISTS (SELECT 1 FROM liens l1 JOIN liens l2 ON l1.enfant = l2.parent WHERE l1.parent = :b AND l2.enfant = :a) AS "petitEnfantDe",
      EXISTS (SELECT 1 FROM liens l1 JOIN liens l2 ON l1.parent = l2.parent WHERE l1.enfant = :a AND l2.enfant = :b) AS "frereSoeur",
      EXISTS (SELECT 1 FROM couple_links WHERE status = 'active' AND is_active = true
              AND ((husband_numero_h = :a AND wife_numero_h = :b) OR (husband_numero_h = :b AND wife_numero_h = :a))) AS conjoint
  `, { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  const r = { ...vide, ...l };
  if (!r.frereSoeur) {
    try {
      const [s] = await sequelize.query(
        `SELECT 1 FROM sibling_links WHERE status = 'active' AND is_active = true
         AND ((numero_h1 = :a AND numero_h2 = :b) OR (numero_h1 = :b AND numero_h2 = :a)) LIMIT 1`,
        { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
      r.frereSoeur = !!s;
    } catch { /* table des liens frère / sœur pas encore créée */ }
  }
  return r;
}

/** Famille proche par un lien confirmé (parent, enfant, grand-parent, petit-enfant, frère, sœur, conjoint). */
export async function estProcheConfirme(a, b) {
  if (!a || !b || a === b) return false;
  return Object.values(await relationsConfirmees(a, b)).some(Boolean);
}

/** Lien de sang confirmé (tout sauf le conjoint). */
export function lienDeSang(r) {
  return r.parentDe || r.enfantDe || r.grandParentDe || r.petitEnfantDe || r.frereSoeur;
}

/** Message de refus quand le genre ne correspond pas au rôle (père = homme, mère = femme). */
export function refusGenreParent(personne, parentType) {
  const genre = String(personne?.genre || '').toUpperCase();
  if (parentType === 'pere' && genre === 'FEMME') return 'Cette personne est une femme : elle ne peut pas être enregistrée comme père. Choisissez « mère ».';
  if (parentType === 'mere' && genre === 'HOMME') return 'Cette personne est un homme : il ne peut pas être enregistré comme mère. Choisissez « père ».';
  return null;
}

/** La personne `cible` fait-elle partie de la famille élargie de `lecteur` ?
 *  Chemin d'au plus `sauts` liens confirmés parent-enfant ou frère / sœur (ex. : un
 *  oncle est à 3 sauts : moi → mon père → mon grand-père → mon oncle). Le conjoint
 *  direct compte aussi, mais jamais la famille du conjoint (visible après un an,
 *  par la page « arbre du conjoint »). */
export async function estDeMaFamilleElargie(lecteur, cible, sauts = 3) {
  if (!lecteur || !cible) return false;
  if (lecteur === cible) return true;
  const requete = (avecFratrie) => `
    WITH RECURSIVE aretes AS (
      SELECT parent_numero_h AS de, child_numero_h AS vers FROM parent_child_links WHERE status = 'active' AND is_active = true
      UNION ALL
      SELECT child_numero_h, parent_numero_h FROM parent_child_links WHERE status = 'active' AND is_active = true
      ${avecFratrie ? `UNION ALL
      SELECT numero_h1, numero_h2 FROM sibling_links WHERE status = 'active' AND is_active = true
      UNION ALL
      SELECT numero_h2, numero_h1 FROM sibling_links WHERE status = 'active' AND is_active = true` : ''}
    ), parcours(n, d) AS (
      SELECT CAST(:lecteur AS VARCHAR), 0
      UNION
      SELECT a.vers, p.d + 1 FROM parcours p JOIN aretes a ON a.de = p.n WHERE p.d < :sauts
    )
    SELECT (EXISTS (SELECT 1 FROM parcours WHERE n = :cible)
      OR EXISTS (SELECT 1 FROM couple_links WHERE status = 'active' AND is_active = true
                 AND ((husband_numero_h = :lecteur AND wife_numero_h = :cible) OR (husband_numero_h = :cible AND wife_numero_h = :lecteur)))
    ) AS ok`;
  const options = { replacements: { lecteur, cible, sauts }, type: sequelize.QueryTypes.SELECT };
  let ligne;
  try {
    [ligne] = await sequelize.query(requete(true), options);
  } catch {
    [ligne] = await sequelize.query(requete(false), options); // table frère / sœur pas encore créée
  }
  return !!ligne?.ok;
}
