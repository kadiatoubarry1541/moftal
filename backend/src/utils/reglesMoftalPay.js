// Règles de l'argent des professionnels (Moftal Pay Pro), fixées par la propriétaire.
import { sequelize } from '../config/database.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';

export const PLAFOND_COMPTE = 20_000_000;   // un compte pro ne garde jamais plus
export const RETRAIT_MIN = 100_000;
export const RETRAIT_MAX = 10_000_000;
export const RETRAIT_ANCIENNETE_MOIS = 1;
export const RETRAIT_DELAI_JOURS = 7;       // un retrait validé par semaine
export const COMMISSION_PCT = 1;            // prise au retrait, en plus des frais de paiement

// Livraison dans tout Conakry, quelle que soit la distance : payée par l'acheteur,
// gardée par Moftal. Offerte dès 3 produits (pareils ou différents), si les produits
// atteignent le montant minimum écrit par l'admin (0 = pas de minimum).
export const LIVRAISON_PRIX = 10_000;
export const LIVRAISON_OFFERTE_DES = 3;
export const LIVRAISON_MIN_MAX = 5_000_000; // garde-fou contre une faute de frappe
export function fraisLivraison(mode, articles, total, minimum) {
  if (mode !== 'livraison') return 0;
  const produits = articles.reduce((n, a) => n + Number(a.quantite), 0);
  return produits >= LIVRAISON_OFFERTE_DES && total >= minimum ? 0 : LIVRAISON_PRIX;
}

// Commande livrée, client silencieux et sans problème signalé : le pro est payé après ce délai
export const VALIDATION_AUTO_JOURS = 3;

const SELECT = sequelize.QueryTypes.SELECT;
let tables = null;
const preparer = () => (tables ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS "moftal_pay_reglages" (
    "cle" VARCHAR(50) PRIMARY KEY, "valeur" NUMERIC NOT NULL, "par" VARCHAR(100), "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS "retraits_frais" (
    "demande_id" UUID PRIMARY KEY, "frais_pct" NUMERIC NOT NULL
  );
`).catch((e) => { tables = null; throw e; }));

async function lireReglage(cle) {
  await preparer();
  const [r] = await sequelize.query('SELECT valeur FROM moftal_pay_reglages WHERE cle = :cle', { replacements: { cle }, type: SELECT });
  return r ? Number(r.valeur) : null;
}
async function ecrireReglage(cle, valeur, par) {
  await preparer();
  await sequelize.query(
    `INSERT INTO moftal_pay_reglages (cle, valeur, par) VALUES (:cle, :valeur, :par)
     ON CONFLICT (cle) DO UPDATE SET valeur = :valeur, par = :par, updated_at = NOW()`, { replacements: { cle, valeur, par } });
}
/** Frais du service de paiement, en %, écrits par l'admin d'après son contrat. null = pas encore écrits. */
export const lireFraisPaiement = () => lireReglage('frais_paiement_pct');
export const ecrireFraisPaiement = (pct, par) => ecrireReglage('frais_paiement_pct', pct, par);
/** Montant minimum des produits pour la livraison offerte, écrit par l'admin. 0 = pas de minimum. */
export const lireMinimumLivraison = async () => (await lireReglage('livraison_offerte_min')) ?? 0;
export const ecrireMinimumLivraison = (montant, par) => ecrireReglage('livraison_offerte_min', montant, par);

/** Ce que le pro reçoit : montant − frais de paiement − 1 %. Arrondi au franc supérieur : Moftal ne perd jamais. */
export function calculerRetrait(montant, fraisPct) {
  const frais = Math.ceil((montant * Math.round(fraisPct * 100)) / 10_000);
  const commission = Math.ceil((montant * COMMISSION_PCT) / 100);
  return { frais, commission, net: montant - frais - commission };
}

/** Le taux annoncé au pro le jour de sa demande reste le sien, même s'il change ensuite. */
export async function garderTaux(demandeId, pct, transaction) {
  if (pct == null) return;
  await sequelize.query('INSERT INTO retraits_frais (demande_id, frais_pct) VALUES (:id, :pct) ON CONFLICT DO NOTHING',
    { replacements: { id: demandeId, pct }, transaction });
}
export async function tauxDesDemandes(ids) {
  await preparer();
  if (!ids.length) return new Map();
  const l = await sequelize.query('SELECT demande_id, frais_pct FROM retraits_frais WHERE demande_id IN (:ids)', { replacements: { ids }, type: SELECT });
  return new Map(l.map((x) => [String(x.demande_id), Number(x.frais_pct)]));
}

/** Ce que le compte peut encore recevoir (commandes payées mais pas encore livrées comprises). */
export async function resteAvantPlafond(proAccountId) {
  const w = await ProfessionalWallet.findOne({ where: { proAccountId } });
  const attente = await sequelize.query(
    `SELECT COALESCE(SUM(montant - frais_livraison), 0) AS m FROM paiements_pro WHERE pro_account_id = :id AND statut IN ('paye', 'prete', 'recuperee', 'livree') AND verse_le IS NULL`,
    { replacements: { id: proAccountId }, type: SELECT }).then(([r]) => Number(r.m)).catch((e) => { if (e?.original?.code === '42P01') return 0; throw e; });
  return PLAFOND_COMPTE - Number(w?.solde || 0) - attente;
}
export const MESSAGE_PLAFOND = `Cet établissement ne peut pas recevoir ce montant pour le moment : son compte Moftal Pay est limité à ${PLAFOND_COMPTE.toLocaleString('fr-FR')} GNF.`;
