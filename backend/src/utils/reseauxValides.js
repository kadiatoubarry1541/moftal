/**
 * Pages « Réseau » (imams et autres professionnels) — règles de la propriétaire :
 *  - une inscription n'est visible et active qu'après l'accord de l'admin ;
 *  - un imam indique sa mosquée ; 3 imams au maximum par mosquée. Au-delà (très
 *    grande mosquée), seul l'admin peut accepter l'exception.
 */
import { sequelize } from '../config/database.js';
import { normaliserLieu } from './responsablesQuartier.js';
import { prevenirAdmins } from './prevenirAdmins.js';

export const MAX_IMAMS_PAR_MOSQUEE = 3;
export const EN_ATTENTE = "Votre inscription n'est pas encore validée par l'administrateur de Moftal.";

const cle = (v) => normaliserLieu(v).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** « La Grande Mosquée » et « grande mosquee » sont la même mosquée. */
const cleMosquee = (v) => {
  const mots = cle(v).split(' ');
  const utiles = mots.filter((m) => !['mosquee', 'mosque', 'masjid', 'la', 'le', 'de', 'du', 'des', 'd', 'l'].includes(m));
  return (utiles.length ? utiles : mots).join(' ');
};

export function memeMosquee(a, b) {
  const qa = cle(a.quartier); const qb = cle(b.quartier);
  return cleMosquee(a.nom) === cleMosquee(b.nom) && cle(a.ville) === cle(b.ville) && cle(a.pays) === cle(b.pays)
    && (!qa || !qb || qa === qb);
}

/** Imams déjà validés dans cette mosquée (sans compter la personne elle-même). */
export async function imamsValides(mosquee, saufNumeroH, transaction) {
  const [lignes] = await sequelize.query(
    `SELECT p.numero_h, p.nom_mosquee AS nom, p.quartier, p.ville, p.pays, TRIM(CONCAT(u.prenom, ' ', u.nom_famille)) AS personne
       FROM imam_network_profiles p LEFT JOIN users u ON u.numero_h = p.numero_h
      WHERE p.statut = 'approved' AND p.is_active = true AND p.numero_h <> :sauf
     UNION
     SELECT p.numero_h, p.nom_structure, p.quartier, p.ville, p.pays, TRIM(CONCAT(u.prenom, ' ', u.nom_famille))
       FROM pro_network_profiles p LEFT JOIN users u ON u.numero_h = p.numero_h
      WHERE p.pro_type = 'imam' AND p.statut = 'approved' AND p.is_active = true AND p.numero_h <> :sauf`,
    { replacements: { sauf: saufNumeroH }, transaction }
  );
  const parPersonne = new Map(lignes.filter((l) => memeMosquee(l, mosquee)).map((l) => [l.numero_h, l.personne || l.numero_h]));
  return [...parPersonne.values()];
}

/** L'admin est prévenu d'une inscription à valider, avec l'alerte si la mosquée a déjà ses 3 imams. */
export async function demanderValidation({ numeroH, personne, nom, quartier, ville, pays, imam }) {
  const lieu = [nom, quartier, ville].filter(Boolean).join(', ');
  const deja = imam ? await imamsValides({ nom, quartier, ville, pays }, numeroH) : [];
  const alerte = deja.length >= MAX_IMAMS_PAR_MOSQUEE
    ? ` ⚠️ Cette mosquée a déjà ${deja.length} imams : ${deja.join(', ')}.` : '';
  await prevenirAdmins(`${personne || 'Un membre'} demande à rejoindre un réseau${imam ? ' comme imam' : ''} (${lieu}).${alerte} À vérifier dans Admin → Réseaux.`,
    alerte ? '⚠️ Plus de 3 imams dans une mosquée' : '🤝 Inscription à valider');
}
