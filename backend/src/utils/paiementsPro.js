// Paiement d'un client à un établissement (site vitrine), versé sur son Moftal Pay Pro.
//   • commande : le client paie en commandant (prix de la gestion). Tout passe par Moftal :
//     l'argent est gardé jusqu'à la livraison, le pro ne voit pas les contacts du client ;
//   • service  : soin, prestation… payé après coup, seulement par un client déjà connu.
// Les frais de paiement et la commission de 1 % sont pris au retrait.
//
// Statuts d'une commande : a_payer → paye → prete (pro) → recuperee (Moftal) → livree (pro payé)
//                          ou a_rembourser → rembourse (fait à la main par l'admin)
import { randomInt, timingSafeEqual } from 'node:crypto';
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import { formuleAvecMoftalPay } from './compteMoftalPayPro.js';
import { SECTEURS } from './liensEtablissement.js';
import { estMembreEcoleDeLaGestion } from './accesEmployes.js';
import { PLAFOND_COMPTE } from './reglesMoftalPay.js';
import { toutOuRien, apresEnregistrement } from './transactionCommune.js';
import { notifierMembreEtablissement, notifierUtilisateur } from './notificationsEtablissement.js';
import { prevenirAdmins } from './prevenirAdmins.js';

const SELECT = sequelize.QueryTypes.SELECT;
export const MONTANT_MIN = 1000;
export const MONTANT_MAX = PLAFOND_COMPTE;

let tablePrete = null;
export const preparerPaiementsPro = () => (tablePrete ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS "paiements_pro" (
    "id"             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "tenant_code"    VARCHAR(100) NOT NULL,
    "pro_account_id" UUID         NOT NULL,
    "payeur"         VARCHAR(100) NOT NULL,
    "nom"            VARCHAR(255) NOT NULL,
    "telephone"      VARCHAR(50),
    "genre"          VARCHAR(20)  NOT NULL,
    "montant"        BIGINT       NOT NULL CHECK ("montant" > 0),
    "articles"       JSONB        NOT NULL DEFAULT '[]',
    "motif"          TEXT,
    "adresse"        TEXT,
    "mode_service"   VARCHAR(20),
    "statut"         VARCHAR(20)  NOT NULL DEFAULT 'a_payer',
    "tx_ref"         VARCHAR(100),
    "paye_le"        TIMESTAMPTZ,
    "livre_le"       TIMESTAMPTZ,
    "verse_le"       TIMESTAMPTZ,
    "code"           VARCHAR(6),
    "essais"         INTEGER      NOT NULL DEFAULT 0,
    "raison"         TEXT,
    "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS "idx_paiements_pro_etab" ON "paiements_pro" ("tenant_code", "paye_le" DESC);
`).catch((e) => { tablePrete = null; throw e; }));

/** Compte qui reçoit l'argent, et genre de paiement de son secteur ; null si aucun paiement possible. */
export async function compteQuiRecoit(tenantCode) {
  const compte = await ProfessionalAccount.findOne({ where: { tenant_code: tenantCode, status: 'approved', isActive: true } });
  const genre = compte && SECTEURS[compte.type]?.paiement;
  if (!genre || compte.subscriptionStatus === 'blocked' || !formuleAvecMoftalPay(compte.planType)) return null;
  return { compte, genre };
}

// Table des produits de chaque secteur : prix fixé par le pro dans sa gestion
const CATALOGUES = {
  commerce:   { table: 'commerce_products', prix: 'prix_vente',    actif: 'is_active = true', stock: true },
  supplier:   { table: 'supplier_products', prix: 'prix_detail',   actif: 'is_active = true', stock: true },
  vendor:     { table: 'retailer_products', prix: 'prix_vente',    actif: 'is_active = true', stock: true },
  retailer:   { table: 'retailer_products', prix: 'prix_vente',    actif: 'is_active = true', stock: true },
  producer:   { table: 'producer_products', prix: 'prix_unitaire', actif: 'is_active = true', stock: true },
  restaurant: { table: 'resto_dishes',      prix: 'prix',          actif: 'disponible = true', stock: false },
};

/** Articles demandés avec le nom et le prix enregistrés par le pro. Renvoie { articles, total } ou { erreur }. */
export async function chiffrerCommande(compte, demandes) {
  const c = CATALOGUES[compte.type];
  const quantites = new Map();
  for (const d of (Array.isArray(demandes) ? demandes : []).slice(0, 50)) {
    const q = Number(d?.quantite);
    if (!Number.isInteger(q) || q < 1 || q > 1000) return { erreur: 'Quantité invalide.' };
    const id = String(d?.id ?? '');
    quantites.set(id, (quantites.get(id) || 0) + q);
  }
  if (!c || !quantites.size) return { erreur: 'Choisissez au moins un article.' };
  const articles = [];
  for (const [id, quantite] of quantites) {
    const echange = /^echange-([0-9a-f-]{36})$/i.exec(id);
    let a;
    if (echange) {
      [a] = await sequelize.query(
        `SELECT title AS nom, price AS prix, quantity AS stock FROM exchange_products
          WHERE id = :id AND numero_h = :proprietaire AND is_active = true AND source_gestion IS NULL`,
        { replacements: { id: echange[1], proprietaire: compte.ownerNumeroH }, type: SELECT });
    } else if (/^\d{1,9}$/.test(id)) {
      [a] = await sequelize.query(
        `SELECT nom, ${c.prix} AS prix${c.stock ? ', stock' : ''} FROM ${c.table} WHERE id = :id AND tenant_code = :code AND ${c.actif}`,
        { replacements: { id: Number(id), code: compte.tenant_code }, type: SELECT });
    }
    if (!a) return { erreur: 'Un article n\'est plus disponible. Rechargez la page et vérifiez votre commande.' };
    const prix = Math.round(Number(a.prix));
    if (!(prix > 0)) return { erreur: `Le prix de « ${a.nom} » n'est pas encore fixé : écrivez à l'établissement.` };
    if (a.stock != null && Number(a.stock) < quantite) return { erreur: `Il ne reste que ${Number(a.stock)} « ${a.nom} ».` };
    articles.push({ id, nom: a.nom, prix, quantite });
  }
  return { articles, total: articles.reduce((t, a) => t + a.prix * a.quantite, 0) };
}

/** Cette personne est-elle déjà cliente (rendez-vous accepté, fiche patient, client ajouté par le pro, parent d'élève) ? */
export async function estDejaClient(compte, numeroH) {
  if (!numeroH) return false;
  const existe = (sql) => sequelize.query(sql, { replacements: { id: compte.id, code: compte.tenant_code, nh: numeroH }, type: SELECT })
    .then((r) => r.length > 0)
    .catch((e) => { if (['42P01', '42703'].includes(e?.original?.code)) return false; throw e; });
  return await existe("SELECT 1 FROM appointments WHERE professional_account_id = :id AND LOWER(patient_numero_h) = LOWER(:nh) AND status = 'accepted' LIMIT 1")
    || await existe('SELECT 1 FROM professional_account_members WHERE professional_account_id = :id AND LOWER(numero_h) = LOWER(:nh) AND is_active = true LIMIT 1')
    || await existe('SELECT 1 FROM clinic_patients WHERE tenant_code = :code AND LOWER(TRIM(numero_h)) = LOWER(:nh) LIMIT 1')
    || (/^(school|madrasa)$/.test(compte.type) && await estMembreEcoleDeLaGestion(numeroH, `/api/${compte.type}-mgmt/${encodeURIComponent(compte.tenant_code)}/`));
}

/** Paiement préparé par cette personne, encore à payer : { amount } ou { error }. */
export async function montantPaiementPro(id, numeroH) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { error: 'Paiement introuvable.' };
  await preparerPaiementsPro();
  const [p] = await sequelize.query('SELECT * FROM paiements_pro WHERE id = :id', { replacements: { id }, type: SELECT });
  if (!p || p.payeur !== numeroH) return { error: 'Paiement introuvable.' };
  if (p.statut !== 'a_payer') return { error: 'Ce paiement est déjà fait.' };
  if (!(await compteQuiRecoit(p.tenant_code))) return { error: 'Cet établissement ne reçoit pas de paiement pour le moment.' };
  return { amount: Number(p.montant) };
}

const somme = (p) => `${Number(p.montant).toLocaleString('fr-FR')} GNF`;
export const numeroCommande = (p) => String(p.id).slice(0, 6).toUpperCase();
const contenu = (p) => (p.genre === 'commande' ? p.articles.map((a) => `${a.nom} ×${a.quantite}`).join(', ') : p.motif);
const lienGestion = (p, compte) => `/${SECTEURS[compte.type]?.gestion}/${p.tenant_code}?paiements=1`;
const compteDe = (p) => ProfessionalAccount.findByPk(p.pro_account_id);

/** L'argent va sur le Moftal Pay du pro, une seule fois (dans une transaction). */
async function verserAuPro(p, compte) {
  const [[ligne]] = await sequelize.query('UPDATE paiements_pro SET verse_le = NOW() WHERE id = :id AND verse_le IS NULL RETURNING id', { replacements: { id: p.id } });
  if (!ligne) throw new Error(`Paiement ${p.id} déjà versé`);
  await ProfessionalWallet.findOrCreate({
    where: { proAccountId: compte.id },
    defaults: { ownerNumeroH: compte.ownerNumeroH, nomPro: compte.name, typePro: compte.type },
  });
  // Ajout fait par la base : deux versements au même instant s'additionnent toujours
  await sequelize.query(
    'UPDATE professional_wallets SET solde = solde + :m, total_recu = total_recu + :m, updated_at = NOW() WHERE pro_account_id = :id',
    { replacements: { m: Number(p.montant), id: compte.id } });
}

/**
 * Paiement confirmé. À appeler dans la transaction du déblocage (payment.js) : tout
 * est enregistré ensemble, ou rien. Service : versé tout de suite ; commande : gardé.
 */
export async function encaisserPaiementPro(payment) {
  await preparerPaiementsPro();
  const [[p]] = await sequelize.query(
    `UPDATE paiements_pro SET statut = 'paye', paye_le = NOW(), tx_ref = :ref, code = CASE WHEN genre = 'commande' THEN :code END
      WHERE id = :id AND statut = 'a_payer' RETURNING *`,
    { replacements: { id: payment.relatedId, ref: payment.txRef, code: String(randomInt(1_000_000)).padStart(6, '0') } });
  // Visible par l'admin dans « Paiements à traiter »
  if (!p) throw new Error(`DOUBLE PAIEMENT à rembourser : paiement ${payment.relatedId} déjà fait`);
  if (Math.round(Number(payment.amount)) !== Number(p.montant)) throw new Error(`Montant différent pour le paiement ${p.id}`);
  const compte = await compteDe(p);
  if (!compte) throw new Error(`Établissement introuvable pour le paiement ${p.id}`);
  if (p.genre === 'service') await verserAuPro(p, compte);
  return { paiement: p, compte };
}

/** Prévient le pro, le client et (commande) l'admin qu'un paiement est arrivé. */
export async function annoncerPaiement(p, compte, recu) {
  if (p.genre === 'service') {
    await notifierMembreEtablissement(p.tenant_code, compte.ownerNumeroH, 'commande', `${p.nom} a payé ${somme(p)} — ${contenu(p)}`, { titre: '💰 Paiement reçu', url: lienGestion(p, compte) });
    await notifierUtilisateur(p.payeur, 'paiement', `Vous avez payé ${somme(p)} à ${compte.name} — ${contenu(p)}. Reçu : ${recu}`, { titre: '✅ Paiement réussi', url: '/mes-achats' });
    return;
  }
  const livraison = p.mode_service === 'livraison';
  await notifierMembreEtablissement(p.tenant_code, compte.ownerNumeroH, 'commande',
    `Commande ${numeroCommande(p)} payée (${somme(p)}) : ${contenu(p)}. Préparez-la : ${livraison ? 'Moftal vient la chercher.' : 'le client vient la prendre avec son code.'}`,
    { url: lienGestion(p, compte) });
  await notifierUtilisateur(p.payeur, 'paiement',
    `Commande ${numeroCommande(p)} payée : ${somme(p)}. Votre code : ${p.code}. Donnez-le seulement quand vous avez la commande en main.`, { titre: '✅ Commande payée', url: '/mes-achats' });
  await prevenirAdmins(`${compte.name} — ${contenu(p)} — ${somme(p)}. ${livraison ? `À livrer : ${p.adresse}` : 'Le client vient chercher.'} Voir Admin → Outils → Commandes.`, '📦 Nouvelle commande payée');
}

/** Change l'étape d'une commande si elle est encore dans un des statuts `depuis`. Renvoie la commande, ou null. */
async function changerStatut(id, depuis, vers, raison = null) {
  const [[p]] = await sequelize.query(
    `UPDATE paiements_pro SET statut = :vers, raison = COALESCE(:raison, raison)
      WHERE id = :id AND genre = 'commande' AND statut IN (:depuis) RETURNING *`,
    { replacements: { id, depuis, vers, raison } });
  return p || null;
}

/** Le pro a préparé la commande. */
export async function commandePrete(p) {
  const r = await changerStatut(p.id, ['paye'], 'prete');
  if (!r) return false;
  const compte = await compteDe(r);
  if (r.mode_service === 'livraison') await prevenirAdmins(`Commande ${numeroCommande(r)} prête chez ${compte?.name} : à aller chercher.`, '📦 Commande prête');
  else await notifierUtilisateur(r.payeur, 'paiement', `Votre commande ${numeroCommande(r)} est prête chez ${compte?.name}. Montrez votre code en la prenant.`, { titre: '📦 Commande prête', url: '/mes-achats' });
  return true;
}

/** Moftal a pris la commande chez le pro : elle part chez le client. */
export async function commandeRecuperee(id) {
  const r = await changerStatut(id, ['paye', 'prete'], 'recuperee');
  if (!r) return false;
  await notifierUtilisateur(r.payeur, 'paiement', `Votre commande ${numeroCommande(r)} est en route.`, { titre: '🛵 Commande en route', url: '/mes-achats' });
  return true;
}

/** Commande remise au client : le pro est payé, une seule fois. */
export async function commandeLivree(id) {
  return toutOuRien(sequelize, async () => {
    const r = await changerStatut(id, ['paye', 'prete', 'recuperee'], 'livree');
    if (!r) return false;
    const compte = await compteDe(r);
    if (!compte) throw new Error(`Établissement introuvable pour la commande ${id}`);
    await verserAuPro(r, compte);
    await sequelize.query('UPDATE paiements_pro SET livre_le = NOW() WHERE id = :id', { replacements: { id } });
    apresEnregistrement(async () => {
      await notifierMembreEtablissement(r.tenant_code, compte.ownerNumeroH, 'commande', `Commande ${numeroCommande(r)} livrée : ${somme(r)} ajoutés à votre Moftal Pay.`, { titre: '💰 Paiement reçu', url: lienGestion(r, compte) });
      await notifierUtilisateur(r.payeur, 'paiement', `Votre commande ${numeroCommande(r)} est livrée. Merci !`, { titre: '✅ Commande livrée', url: '/mes-achats' });
    });
    return true;
  });
}

/** Commande prise sur place : le pro tape le code du client. 5 essais, puis seul Moftal peut valider. */
export async function remettreAvecCode(p, code) {
  const [[r]] = await sequelize.query(
    `UPDATE paiements_pro SET essais = essais + 1 WHERE id = :id AND genre = 'commande' AND mode_service = 'emporter'
        AND statut IN ('paye', 'prete') AND essais < 5 RETURNING code`, { replacements: { id: p.id } });
  if (!r) return { erreur: 'Cette commande ne peut pas être validée ici. Écrivez à Moftal.' };
  const a = Buffer.from(String(r.code)), b = Buffer.from(String(code ?? '').trim());
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { erreur: 'Code incorrect. Demandez au client le code reçu sur Moftal.' };
  return (await commandeLivree(p.id)) ? {} : { erreur: 'Cette commande vient de changer. Rechargez la page.' };
}

/** La commande n'ira pas au bout : le client doit être remboursé par l'admin. */
export async function commandeARembourser(id, raison, parMoftal) {
  const r = await changerStatut(id, parMoftal ? ['paye', 'prete', 'recuperee'] : ['paye', 'prete'], 'a_rembourser', raison);
  if (!r) return false;
  const compte = await compteDe(r);
  await notifierUtilisateur(r.payeur, 'paiement', `Votre commande ${numeroCommande(r)} ne peut pas être livrée (${raison}). Moftal vous rembourse ${somme(r)}.`, { titre: '↩️ Remboursement', url: '/mes-achats' });
  if (parMoftal) { if (compte) await notifierMembreEtablissement(r.tenant_code, compte.ownerNumeroH, 'commande', `Commande ${numeroCommande(r)} annulée par Moftal : ${raison}`, { titre: '❌ Commande annulée', url: lienGestion(r, compte) }); }
  else await prevenirAdmins(`${compte?.name} ne peut pas fournir la commande ${numeroCommande(r)} (${raison}). Client à rembourser : ${somme(r)}.`, '↩️ Remboursement à faire');
  return true;
}

export async function commandeRemboursee(id) {
  const r = await changerStatut(id, ['a_rembourser'], 'rembourse');
  if (!r) return false;
  await notifierUtilisateur(r.payeur, 'paiement', `Commande ${numeroCommande(r)} : ${somme(r)} vous ont été rendus.`, { titre: '✅ Remboursement fait', url: '/mes-achats' });
  return true;
}
