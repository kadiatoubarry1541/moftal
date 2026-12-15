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
