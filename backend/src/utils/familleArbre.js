// Espace Famille (messages, galerie partagée, médias « problèmes ») : il appartient
// aux arbres familiaux de la personne, jamais à tous ceux qui portent le même nom.
// Avant, tous les « Diallo » du pays lisaient les messages et les photos des autres
// Diallo (et n'importe qui pouvait écrire « Diallo » dans son profil pour y entrer).
// Les données gardent leur colonne family_name : on filtre en plus par auteur, qui
// doit être membre d'un des arbres de la personne.
import { Op } from 'sequelize';
import { FamilyTree } from '../models/additional.js';
import { familleDeSang } from './liensFamille.js';

/** Arbres actifs dont la personne est membre. */
export async function arbresDe(numeroH) {
  if (!numeroH) return [];
  return FamilyTree.findAll({
    where: { members: { [Op.contains]: [numeroH] }, isActive: true },
    attributes: ['id', 'members', 'deceasedMembers'],
  });
}

/** NuméroH de sa famille (elle-même comprise) : les membres de ses arbres (frères
 *  et sœurs) et sa famille de sang confirmée (parents, enfants, grands-parents,
 *  petits-enfants, oncles, tantes, neveux, nièces). Jamais une autre famille, même
 *  du même nom : sans lien confirmé, deux familles ne se voient pas. */
export async function membresDeMaFamille(numeroH, arbres = null) {
  const liste = arbres || await arbresDe(numeroH);
  const membres = new Set(numeroH ? [numeroH] : []);
  try {
    for (const n of await familleDeSang(numeroH)) membres.add(n);
  } catch { /* tables des liens pas encore créées : on garde les arbres */ }
  for (const a of liste) for (const n of (Array.isArray(a.members) ? a.members : [])) if (n) membres.add(n);
  return membres;
}

/** Salons temps réel de ses arbres (un par arbre). */
export function salonsFamille(arbres) {
  return (arbres || []).map((a) => `famille-arbre-${a.id}`);
}

/** Salons personnels des membres de sa famille (temps réel, un par personne). */
export function salonsPersonnes(membres) {
  return [...(membres || [])].map((n) => `user-${n}`);
}

/** L'arbre principal d'une personne : une famille est UN arbre qui continue de
 *  génération en génération. C'est l'arbre où elle est avec son père confirmé
 *  (sinon avec sa mère confirmée), celui de la lignée de son père en priorité.
 *  Null si aucun de ses arbres ne contient l'un de ses parents (les appelants
 *  gardent alors leur ancien choix : les arbres déjà faits restent tels quels). */
export async function arbrePrincipal(numeroH, profondeur = 0) {
  if (!numeroH || profondeur > 12) return null;
  const arbres = await FamilyTree.findAll({
    where: { members: { [Op.contains]: [numeroH] }, isActive: true },
    order: [['createdAt', 'ASC']],
  });
  if (!arbres.length) return null;
  const { default: ParentChildLink } = await import('../models/ParentChildLink.js');
  const liens = await ParentChildLink.findAll({
    where: { childNumeroH: numeroH, status: 'active', isActive: true },
    attributes: ['parentNumeroH', 'parentType'],
  });
  for (const type of ['pere', 'mere']) {
    const parent = liens.find((l) => l.parentType === type)?.parentNumeroH;
    if (!parent) continue;
    const communs = arbres.filter((a) => (a.members || []).includes(parent));
    if (!communs.length) continue;
    if (communs.length === 1) return communs[0];
    const duParent = await arbrePrincipal(parent, profondeur + 1);
    return communs.find((a) => duParent && a.id === duParent.id)
      || communs.sort((x, y) => (y.members || []).length - (x.members || []).length)[0];
  }
  return null;
}
