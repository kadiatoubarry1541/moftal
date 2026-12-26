// Ce que chaque membre de ma famille est POUR MOI (père, sœur, tante, cousin…) :
// affiché à côté de son nom dans la messagerie. Seulement des liens confirmés ;
// un membre de l'arbre sans lien direct connu est simplement « de la famille ».
import { sequelize } from '../config/database.js';
import { ensureLiensDeclares } from './liensFamille.js';

const MOTS = {
  pere: 'Père', mere: 'Mère', parent: ['Père', 'Mère'], conjoint: ['Mari', 'Épouse'], enfant: ['Fils', 'Fille'],
  fratrie: ['Frère', 'Sœur'], grandParent: ['Grand-père', 'Grand-mère'], petitEnfant: ['Petit-fils', 'Petite-fille'],
  oncle: ['Oncle', 'Tante'], neveu: ['Neveu', 'Nièce'], cousin: ['Cousin', 'Cousine'],
};
// Relations déclarées (famille élargie) : [vue par celui qui l'a choisie, vue par l'autre]
const DECLAREES = {
  'grand-pere': ['grandParent', 'petitEnfant'], 'grand-mere': ['grandParent', 'petitEnfant'],
  oncle: ['oncle', 'neveu'], tante: ['oncle', 'neveu'], neveu: ['neveu', 'oncle'], niece: ['neveu', 'oncle'],
  cousin: ['cousin', 'cousin'], cousine: ['cousin', 'cousin'],
};

const lire = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

/**
 * @param {string} moi
 * @param {{numeroH: string, genre?: string}[]} personnes
 * @returns {Promise<Map<string, string>>} NuméroH → « Père », « Tante »…
 */
export async function relationsAvec(moi, personnes) {
  const mots = new Map();
  if (!moi || !personnes.length) return mots;
  const tous = [...new Set([moi, ...personnes.map((p) => p.numeroH)])];
  const [pc, fratries, couples, declares] = await Promise.all([
    lire(`SELECT parent_numero_h AS p, child_numero_h AS e, parent_type AS t FROM parent_child_links
           WHERE status = 'active' AND is_active = true AND (parent_numero_h IN (:tous) OR child_numero_h IN (:tous))`, { tous }),
    // Tables créées à la première utilisation : absentes = aucun lien de ce genre
    lire(`SELECT numero_h1 AS a, numero_h2 AS b FROM sibling_links
           WHERE status = 'active' AND is_active = true AND (numero_h1 IN (:tous) OR numero_h2 IN (:tous))`, { tous }).catch(() => []),
    lire(`SELECT husband_numero_h AS a, wife_numero_h AS b FROM couple_links
           WHERE status = 'active' AND is_active = true AND COALESCE(is_archived, false) = false
             AND (husband_numero_h = :moi OR wife_numero_h = :moi)`, { moi }),
    ensureLiensDeclares().then(() => lire(`SELECT demandeur_numero_h AS a, cible_numero_h AS b, relation FROM liens_famille_declares
           WHERE status = 'active' AND is_active = true AND (demandeur_numero_h = :moi OR cible_numero_h = :moi)`, { moi })).catch(() => []),
  ]);

  const parents = (n) => pc.filter((l) => l.e === n).map((l) => l.p);
  const enfants = (n) => pc.filter((l) => l.p === n).map((l) => l.e);
  const uniques = (liste, sauf = []) => [...new Set(liste)].filter((n) => n && !sauf.includes(n));
  const freres = (n) => uniques([
    ...parents(n).flatMap(enfants), ...fratries.filter((f) => f.a === n).map((f) => f.b), ...fratries.filter((f) => f.b === n).map((f) => f.a),
  ], [n]);

  const mesParents = parents(moi);
  const mesFreres = freres(moi);
  const oncles = uniques(mesParents.flatMap(freres), mesParents);
  // Du lien le plus proche au plus lointain : le premier trouvé est gardé
  const cles = new Map();
  const noter = (liste, cle) => liste.forEach((n) => { if (n !== moi && !cles.has(n)) cles.set(n, cle); });
  noter(couples.flatMap((c) => [c.a, c.b]), 'conjoint');
  pc.filter((l) => l.e === moi).forEach((l) => noter([l.p], l.t === 'pere' || l.t === 'mere' ? l.t : 'parent'));
  noter(enfants(moi), 'enfant');
  noter(mesFreres, 'fratrie');
  noter(mesParents.flatMap(parents), 'grandParent');
  noter(enfants(moi).flatMap(enfants), 'petitEnfant');
  noter(oncles, 'oncle');
  noter(mesFreres.flatMap(enfants), 'neveu');
  noter(oncles.flatMap(enfants), 'cousin');
  declares.forEach((d) => {
    const paire = DECLAREES[d.relation];
    if (paire) noter([d.a === moi ? d.b : d.a], paire[d.a === moi ? 0 : 1]);
  });

  for (const p of personnes) {
    const mot = MOTS[cles.get(p.numeroH)];
    if (!mot) continue;
    const genre = String(p.genre || '').toUpperCase();
    if (typeof mot === 'string') mots.set(p.numeroH, mot);
    else if (genre === 'HOMME' || genre === 'FEMME') mots.set(p.numeroH, mot[genre === 'FEMME' ? 1 : 0]);
  }
  return mots;
}

/** Photo montrée aux autres : jamais celle d'une personne qui ne montre que son nom. */
export const photoVisible = (u) => (u && u.treeVisibility !== 'name_only' ? u.photo || null : null);
