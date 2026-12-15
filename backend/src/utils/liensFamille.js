// Liens de famille confirmés entre deux personnes (parent / enfant, grand-parent,
// frère / sœur, conjoint) — pour refuser les liens impossibles (se marier avec sa
// sœur, être son propre père…) et pour savoir qui est de la famille proche.
import { sequelize } from '../config/database.js';

/** Table des liens de famille élargie déclarés puis confirmés (grands-parents,
 *  oncles, tantes, cousins, neveux, nièces ajoutés directement). Créée une fois. */
let tableLiensDeclares = null;
export function ensureLiensDeclares() {
  if (!tableLiensDeclares) {
    tableLiensDeclares = (async () => {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS "liens_famille_declares" (
          "id"                 UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          "demandeur_numero_h" VARCHAR(255) NOT NULL,
          "cible_numero_h"     VARCHAR(255) NOT NULL,
          "relation"           VARCHAR(30)  NOT NULL,
          "cote"               VARCHAR(10),
          "status"             VARCHAR(20)  NOT NULL DEFAULT 'pending',
          "is_active"          BOOLEAN      NOT NULL DEFAULT true,
          "confirmed_at"       TIMESTAMPTZ,
          "created_at"         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          "updated_at"         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );`);
      await sequelize.query('CREATE INDEX IF NOT EXISTS idx_lfd_demandeur ON "liens_famille_declares" ("demandeur_numero_h");').catch(() => {});
      await sequelize.query('CREATE INDEX IF NOT EXISTS idx_lfd_cible ON "liens_famille_declares" ("cible_numero_h");').catch(() => {});
    })().catch((err) => { tableLiensDeclares = null; throw err; });
  }
  return tableLiensDeclares;
}

/** Relation déclarée et confirmée (ou en attente si `avecAttente`) entre a et b, sinon null. */
export async function lienDeclare(a, b, avecAttente = false) {
  if (!a || !b) return null;
  try {
    await ensureLiensDeclares();
    const [l] = await sequelize.query(
      `SELECT relation FROM liens_famille_declares WHERE is_active = true AND status IN (:statuts)
         AND ((demandeur_numero_h = :a AND cible_numero_h = :b) OR (demandeur_numero_h = :b AND cible_numero_h = :a)) LIMIT 1`,
      { replacements: { a, b, statuts: avecAttente ? ['active', 'pending'] : ['active'] }, type: sequelize.QueryTypes.SELECT });
    return l?.relation || null;
  } catch { return null; }
}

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

/** Famille de sang de `numeroH` (elle-même comprise) : les personnes qui ont avec
 *  elle un ancêtre commun confirmé à au plus deux générations des deux côtés —
 *  parents, enfants, grands-parents, petits-enfants, frères, sœurs, oncles, tantes,
 *  neveux, nièces, cousins, cousines. On ne remonte jamais après être descendu :
 *  la mère d'une demi-sœur, la famille d'un conjoint ou d'un beau-parent sont
 *  d'autres familles. Un frère / une sœur lié(e) directement (parents décédés ou
 *  inconnus) compte comme un enfant des mêmes parents. */
export async function familleDeSang(numeroH) {
  const membres = new Set(numeroH ? [numeroH] : []);
  if (!numeroH) return membres;
  const requete = (avecFratrie) => `
    WITH RECURSIVE pc AS (
      SELECT parent_numero_h AS parent, child_numero_h AS enfant FROM parent_child_links
      WHERE status = 'active' AND is_active = true
    ), fr AS (
      ${avecFratrie ? `SELECT numero_h1 AS a, numero_h2 AS b FROM sibling_links WHERE status = 'active' AND is_active = true
      UNION ALL SELECT numero_h2, numero_h1 FROM sibling_links WHERE status = 'active' AND is_active = true`
    : 'SELECT NULL::varchar AS a, NULL::varchar AS b WHERE false'}
    ), ancetres(n, d) AS (
      SELECT CAST(:numeroH AS VARCHAR), 0
      UNION
      SELECT pc.parent, a.d + 1 FROM ancetres a JOIN pc ON pc.enfant = a.n WHERE a.d < 2
    ), souches(n, d) AS (
      SELECT n, d FROM ancetres
      UNION
      SELECT fr.b, a.d FROM ancetres a JOIN fr ON fr.a = a.n
    ), descendants(n, d) AS (
      SELECT n, d FROM souches
      UNION
      SELECT pc.enfant, x.d - 1 FROM descendants x JOIN pc ON pc.parent = x.n WHERE x.d > -2
    )
    SELECT DISTINCT n FROM descendants`;
  const options = { replacements: { numeroH }, type: sequelize.QueryTypes.SELECT };
  let lignes;
  try {
    lignes = await sequelize.query(requete(true), options);
  } catch {
    lignes = await sequelize.query(requete(false), options); // table frère / sœur pas encore créée
  }
  for (const l of lignes) if (l.n) membres.add(l.n);
  // Famille élargie ajoutée directement et confirmée (grand-parent, oncle, cousin…) :
  // seulement la personne elle-même, jamais toute sa famille à elle
  try {
    await ensureLiensDeclares();
    const declares = await sequelize.query(
      `SELECT CASE WHEN demandeur_numero_h = :numeroH THEN cible_numero_h ELSE demandeur_numero_h END AS n
         FROM liens_famille_declares WHERE status = 'active' AND is_active = true
          AND (demandeur_numero_h = :numeroH OR cible_numero_h = :numeroH)`,
      { replacements: { numeroH }, type: sequelize.QueryTypes.SELECT });
    for (const l of declares) if (l.n) membres.add(l.n);
  } catch { /* table pas encore créée */ }
  return membres;
}

/** Conjoint confirmé de a et b ? */
export async function sontConjoints(a, b) {
  if (!a || !b) return false;
  const [l] = await sequelize.query(`
    SELECT 1 AS ok FROM couple_links WHERE status = 'active' AND is_active = true
      AND ((husband_numero_h = :a AND wife_numero_h = :b) OR (husband_numero_h = :b AND wife_numero_h = :a)) LIMIT 1`,
  { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  return !!l;
}

/** La personne `cible` fait-elle partie de la famille élargie de `lecteur` ?
 *  Famille de sang (ancêtre commun confirmé proche) ou conjoint direct — jamais la
 *  famille du conjoint (visible après un an, par la page « arbre du conjoint »). */
export async function estDeMaFamilleElargie(lecteur, cible) {
  if (!lecteur || !cible) return false;
  if (lecteur === cible) return true;
  if ((await familleDeSang(lecteur)).has(cible)) return true;
  return sontConjoints(lecteur, cible);
}

/** Parent confirmé de ce type (père ou mère) déjà enregistré pour l'enfant, autre que `sauf`. */
export async function autreParentConfirme(enfant, parentType, sauf = null) {
  if (!enfant || !parentType) return null;
  const [l] = await sequelize.query(`
    SELECT parent_numero_h AS n FROM parent_child_links
    WHERE child_numero_h = :enfant AND parent_type = :parentType AND status = 'active' AND is_active = true
      AND (CAST(:sauf AS VARCHAR) IS NULL OR parent_numero_h <> :sauf) LIMIT 1`,
  { replacements: { enfant, parentType, sauf }, type: sequelize.QueryTypes.SELECT });
  return l?.n || null;
}

/** Message de refus : une personne n'a qu'un père et qu'une mère confirmés. */
export function refusDeuxiemeParent(parentType, pourMoi = true) {
  const mere = parentType === 'mere';
  const qui = mere ? 'une mère confirmée' : 'un père confirmé';
  return pourMoi
    ? `Vous avez déjà ${qui} dans l'arbre. Si c'est une erreur, retirez d'abord ce lien depuis « Mes Parents ».`
    : `Cette personne a déjà ${qui} dans l'arbre : elle ne peut pas en avoir ${mere ? 'une deuxième' : 'un deuxième'}.`;
}

/** a et b sont-ils le père et la mère d'un même enfant (liens confirmés) ? */
export async function sontCoParents(a, b) {
  if (!a || !b) return false;
  const [l] = await sequelize.query(`
    SELECT 1 AS ok FROM parent_child_links x JOIN parent_child_links y ON y.child_numero_h = x.child_numero_h
    WHERE x.parent_numero_h = :a AND y.parent_numero_h = :b
      AND x.status = 'active' AND x.is_active = true AND y.status = 'active' AND y.is_active = true LIMIT 1`,
  { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  return !!l;
}

/** Lien de couple le plus récent entre deux personnes (actif, séparé ou rompu). */
export async function lienDeCouple(a, b) {
  if (!a || !b) return null;
  const [l] = await sequelize.query(`
    SELECT id, status, is_active, is_archived, confirmed_at, created_at,
           deleted_by_numero_h1, deleted_by_numero_h2
      FROM couple_links
     WHERE ((husband_numero_h = :a AND wife_numero_h = :b) OR (husband_numero_h = :b AND wife_numero_h = :a))
       AND status IN ('active', 'broken')
     ORDER BY (status = 'active' AND is_active = true) DESC, created_at DESC
     LIMIT 1`,
  { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  if (!l) return null;
  const actif = l.status === 'active' && l.is_active && !l.is_archived;
  const depuis = l.confirmed_at || l.created_at;
  const jours = depuis ? Math.floor((Date.now() - new Date(depuis).getTime()) / 86400000) : 0;
  return { ...l, actif, separe: !actif, jours, rompuPar: [l.deleted_by_numero_h1, l.deleted_by_numero_h2].filter(Boolean) };
}

export const JOURS_ACCES_COMPLET_CONJOINT = 365;

/** Accès de `lecteur` à la famille de son conjoint `conjoint` :
 *  - « visite »  : couple confirmé (moins d'un an) — l'arbre, ses membres et sa galerie ;
 *  - « complet » : après un an — en plus le groupe de messages de sa famille ;
 *  - « bloque »  : séparés — la personne reste dans l'arbre, mais plus aucun accès ;
 *  - null        : pas de couple entre eux. */
export async function accesFamilleConjoint(lecteur, conjoint) {
  const l = await lienDeCouple(lecteur, conjoint);
  if (!l) return { niveau: null, lien: null };
  if (!l.actif) return { niveau: 'bloque', lien: l };
  return { niveau: l.jours >= JOURS_ACCES_COMPLET_CONJOINT ? 'complet' : 'visite', lien: l };
}

/** Ont-ils au moins un enfant confirmé ensemble ? */
export async function ontDesEnfantsEnsemble(a, b) {
  if (!a || !b) return false;
  const [l] = await sequelize.query(`
    SELECT 1 AS ok FROM parent_child_links x
      JOIN parent_child_links y ON y.child_numero_h = x.child_numero_h
     WHERE x.parent_numero_h = :a AND y.parent_numero_h = :b
       AND x.is_active = true AND y.is_active = true AND x.status = 'active' AND y.status = 'active'
     LIMIT 1`,
  { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  return !!l;
}
