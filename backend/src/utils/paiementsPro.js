// Paiement d'un client à un établissement (site vitrine), versé sur son Moftal Pay Pro.
//   • commande : le client paie en commandant (prix de la gestion). Tout passe par Moftal :
//     l'argent est gardé jusqu'à la livraison, le pro ne voit pas les contacts du client ;
//   • service  : soin, prestation… payé après coup, seulement par un client déjà connu.
// Les frais de paiement et la commission de 1 % sont pris au retrait.
//
// Statuts d'une commande : a_payer → paye → prete (pro) → recuperee (Moftal) → livree
//   → validee : le client confirme par une courte vidéo, et SEULEMENT là le pro est payé
//     (ou l'admin débloque lui-même, avec une raison) ;
//   ou a_rembourser → rembourse (fait à la main par l'admin).
// « montant » = ce que le client paie ; « frais_livraison » en fait partie et reste à Moftal.
import { randomInt, timingSafeEqual } from 'node:crypto';
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import { formuleAvecMoftalPay } from './compteMoftalPayPro.js';
import { SECTEURS } from './liensEtablissement.js';
import { estMembreEcoleDeLaGestion } from './accesEmployes.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';
import { PLAFOND_COMPTE, VALIDATION_AUTO_JOURS } from './reglesMoftalPay.js';
import { preparerVenteMoftal, venteMoftalVersGestion, suivreVenteMoftal } from '../services/versGestion.js';
import { toutOuRien, apresEnregistrement } from './transactionCommune.js';
import { notifierMembreEtablissement, notifierUtilisateur } from './notificationsEtablissement.js';
import { prevenirAdmins } from './prevenirAdmins.js';
import { sortirDuStock } from './articlesVente.js';
import { synchroniserStock } from '../services/syncEchange.js';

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
    "frais_livraison" BIGINT      NOT NULL DEFAULT 0 CHECK ("frais_livraison" >= 0 AND "frais_livraison" <= "montant"),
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
    "video"          TEXT,
    "probleme"       TEXT,
    "debloque_par"   VARCHAR(100),
    "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS "idx_paiements_pro_etab" ON "paiements_pro" ("tenant_code", "paye_le" DESC);
  CREATE INDEX IF NOT EXISTS "idx_paiements_pro_payeur" ON "paiements_pro" ("payeur", "paye_le" DESC);
`).catch((e) => { tablePrete = null; throw e; }));

/** Compte qui reçoit l'argent, et genre de paiement de son secteur ; null si aucun paiement possible. */
export async function compteQuiRecoit(tenantCode) {
  const compte = await ProfessionalAccount.findOne({ where: { tenant_code: tenantCode, status: 'approved', isActive: true } });
  const genre = compte && SECTEURS[compte.type]?.paiement;
  return genre && peutRecevoir(compte) ? { compte, genre } : null;
}

// Vendeur de l'Échange : pas d'établissement, mais un compte qui reçoit l'argent
const estVendeurEchange = (c) => c?.type === 'moftal_vendor';
const peutRecevoir = (c) => !!c && c.status === 'approved' && c.isActive !== false && c.subscriptionStatus !== 'blocked'
  && (estVendeurEchange(c) || (formuleAvecMoftalPay(c.planType) && !!SECTEURS[c.type]?.paiement));
export const codeDuCompte = (c) => c.tenant_code || `ECHANGE-${c.id}`;

/** Compte qui reçoit l'argent d'une publication de l'Échange ; null = payable seulement avec Moftal, à la main. */
export async function compteDuProduit(produit) {
  const vendeur = produit?.numero_h;
  if (!vendeur || !(Number(produit.price) > 0) || !/^(GNF|FG)?$/i.test(String(produit.currency || '').trim())) return null;
  // Produit venu d'une gestion : l'argent va à CET établissement
  const source = /^([a-z_]+):(\d+)$/.exec(produit.source_gestion || '');
  if (source && Object.values(CATALOGUES).some((c) => c.table === source[1])) {
    const [l] = await sequelize.query(`SELECT tenant_code FROM ${source[1]} WHERE id = :id`, { replacements: { id: Number(source[2]) }, type: SELECT });
    return (l && (await compteQuiRecoit(l.tenant_code))?.compte) || null;
  }
  const comptes = (await ProfessionalAccount.findAll({ where: { ownerNumeroH: vendeur, status: 'approved' }, order: [['created_at', 'ASC']] })).filter(peutRecevoir);
  return comptes.find((c) => c.tenant_code && SECTEURS[c.type]?.paiement === 'commande')
    || comptes.find((c) => estVendeurEchange(c) && c.subSector === produit.category) || null;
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

/** Ligne de gestion d'un article : { table, id }, ou null (plat de restaurant, vendeur de l'Échange sans stock suivi). */
async function ligneDeStock(compte, idArticle) {
  const c = CATALOGUES[compte.type];
  if (!c?.stock || !compte.tenant_code) return null;
  const echange = /^echange-([0-9a-f-]{36})$/i.exec(idArticle);
  if (!echange) return { table: c.table, id: Number(idArticle) };
  const [e] = await sequelize.query("SELECT to_jsonb(e)->>'source_gestion' AS source FROM exchange_products e WHERE id = :id", { replacements: { id: echange[1] }, type: SELECT });
  const source = /^([a-z_]+):(\d+)$/.exec(e?.source || '');
  return source?.[1] === c.table ? { table: c.table, id: Number(source[2]) } : null;
}
export async function mouvementCommerce(table, code, id, delta, reason) {
  if (table !== 'commerce_products') return;
  // Table créée à la première ouverture de la gestion : absente, on ne bloque pas le paiement
  const [{ t }] = await sequelize.query("SELECT to_regclass('commerce_stock_movements') AS t", { type: SELECT });
  if (t) await sequelize.query('INSERT INTO commerce_stock_movements (tenant_code, product_id, delta, reason) VALUES (:code, :id, :delta, :reason)', { replacements: { code, id, delta, reason } });
}

/**
 * Commande payée : les articles sortent du stock tout de suite, sinon le même
 * dernier article était vendu à plusieurs clients. Ce qui est vraiment sorti est gardé
 * sur chaque article (`sorti`), pour le rendre si Moftal annule avant l'enlèvement.
 */
async function sortirArticles(p, compte) {
  const lignes = [];
  for (const a of p.articles) lignes.push({ a, ligne: await ligneDeStock(compte, a.id) });
  // Toujours dans le même ordre : deux commandes au même instant ne se bloquent pas
  lignes.sort((x, y) => (x.ligne?.id || 0) - (y.ligne?.id || 0));
  for (const { a, ligne } of lignes) {
    if (!ligne) continue;
    a.sorti = await sortirDuStock(ligne.table, { id: ligne.id, code: compte.tenant_code, quantite: a.quantite });
    a.stock = ligne;
    // Deux clients ont payé le dernier au même instant : le pro et l'admin sont prévenus
    if (a.sorti < a.quantite) a.manque = a.quantite - a.sorti;
    if (a.sorti) await mouvementCommerce(ligne.table, compte.tenant_code, ligne.id, -a.sorti, 'commande Moftal');
  }
  if (!lignes.some((l) => l.ligne)) return;
  await sequelize.query('UPDATE paiements_pro SET articles = CAST(:articles AS JSONB) WHERE id = :id', { replacements: { id: p.id, articles: JSON.stringify(p.articles) } });
  apresEnregistrement(() => synchroniserStock(CATALOGUES[compte.type].table, compte.tenant_code));
}
export async function rendreArticles(p, compte) {
  const tables = Object.values(CATALOGUES).filter((c) => c.stock).map((c) => c.table);
  const rendus = p.articles.filter((a) => a.sorti > 0 && tables.includes(a.stock?.table)).sort((x, y) => x.stock.id - y.stock.id);
  for (const { sorti, stock } of rendus) {
    await sequelize.query(`UPDATE ${stock.table} SET stock = stock + :sorti WHERE id = :id AND tenant_code = :code`, { replacements: { sorti, id: stock.id, code: p.tenant_code } });
    await mouvementCommerce(stock.table, p.tenant_code, stock.id, sorti, 'commande Moftal annulée');
  }
  if (rendus.length && compte) apresEnregistrement(() => synchroniserStock(rendus[0].stock.table, p.tenant_code));
}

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
  if (!quantites.size) return { erreur: 'Choisissez au moins un article.' };
  const articles = [];
  for (const [id, quantite] of quantites) {
    const echange = /^echange-([0-9a-f-]{36})$/i.exec(id);
    let a;
    if (echange) {
      [a] = await sequelize.query(
        // Stock réel seulement si le produit vient d'une gestion : ailleurs « quantity » vaut 1 par défaut, jamais saisi
        `SELECT title AS nom, price AS prix, CASE WHEN to_jsonb(e)->>'source_gestion' IS NOT NULL THEN quantity END AS stock FROM exchange_products e
          WHERE id = :id AND numero_h = :proprietaire AND is_active = true AND is_available IS NOT FALSE`,
        { replacements: { id: echange[1], proprietaire: compte.ownerNumeroH }, type: SELECT });
    } else if (c && /^\d{1,9}$/.test(id)) {
      [a] = await sequelize.query(
        `SELECT nom, ${c.prix} AS prix${c.stock ? ', stock' : ''} FROM ${c.table} WHERE id = :id AND tenant_code = :code AND ${c.actif}`,
        { replacements: { id: Number(id), code: compte.tenant_code }, type: SELECT });
    }
    if (!a) return { erreur: 'Un article n\'est plus disponible. Rechargez la page et vérifiez votre commande.' };
    const prix = Math.round(Number(a.prix));
    if (!(prix > 0)) return { erreur: `Le prix de « ${a.nom} » n'est pas encore fixé : écrivez à l'établissement.` };
    if (a.stock != null && Number(a.stock) <= 0) return { erreur: 'Un article de votre commande vient d\'être vendu : il n\'en reste plus.' };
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
  const compte = await compteDe(p);
  if (!peutRecevoir(compte)) return { error: 'Cet établissement ne reçoit pas de paiement pour le moment.' };
  // Un article a pu être vendu depuis la préparation de la commande : on ne fait pas payer pour rien
  if (p.genre === 'commande') {
    const { erreur } = await chiffrerCommande(compte, p.articles);
    if (erreur) return { error: erreur };
  }
  return { amount: Number(p.montant) };
}

const gnf = (n) => `${Number(n).toLocaleString('fr-FR')} GNF`;
const somme = (p) => gnf(p.montant);
/** Part du professionnel : tout, sauf la livraison. */
export const partDuPro = (p) => Number(p.montant) - Number(p.frais_livraison || 0);
export const numeroCommande = (p) => String(p.id).slice(0, 6).toUpperCase();
const contenu = (p) => (p.genre === 'commande' ? p.articles.map((a) => `${a.nom} ×${a.quantite}`).join(', ') : p.motif);
const lienGestion = (p, compte) => `/${SECTEURS[compte.type]?.gestion}/${p.tenant_code}?paiements=1`;
const compteDe = (p) => ProfessionalAccount.findByPk(p.pro_account_id);
const prevenirClient = (p, titre, message) => notifierUtilisateur(p.payeur, 'paiement', message, { titre, url: '/mes-achats' });
// Établissement : aussi dans son journal ; vendeur de l'Échange : dans ses commandes.
// Abonnement non payé : on lui dit seulement qu'une commande l'attend.
async function prevenirPro(p, compte, titre, message) {
  if (!compte) return;
  const texte = (await abonnementAJour(compte)) ? message : 'Une commande payée vous attend. Réglez votre abonnement pour la voir.';
  if (estVendeurEchange(compte)) await notifierUtilisateur(compte.ownerNumeroH, 'commande', texte, { titre, url: '/mes-comptes-pro?commandes=1' });
  else await notifierMembreEtablissement(p.tenant_code, compte.ownerNumeroH, 'commande', texte, { titre, url: lienGestion(p, compte) });
}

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
    { replacements: { m: partDuPro(p), id: compte.id } });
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
  else {
    await preparerVenteMoftal(compte.type);
    await sortirArticles(p, compte);
    await venteMoftalVersGestion(p, compte, { numero: numeroCommande(p), total: partDuPro(p) });
  }
  return { paiement: p, compte };
}

/** Prévient le pro, le client et l'admin qu'un paiement est arrivé. */
export async function annoncerPaiement(p, compte, recu) {
  if (p.genre === 'service') {
    await prevenirPro(p, compte, '💰 Paiement reçu', `${p.nom} a payé ${somme(p)} — ${contenu(p)}`);
    await prevenirClient(p, '✅ Paiement réussi', `Vous avez payé ${somme(p)} à ${compte.name} — ${contenu(p)}. Reçu : ${recu}`);
    return;
  }
  const livraison = p.mode_service === 'livraison';
  await prevenirPro(p, compte, '📦 Commande payée',
    `Commande ${numeroCommande(p)} payée (${gnf(partDuPro(p))}) : ${contenu(p)}. Préparez-la : ${livraison ? 'Moftal vient la chercher.' : 'le client vient la prendre avec son code.'}`);
  const manques = p.articles.filter((a) => a.manque).map((a) => `${a.manque} × ${a.nom}`).join(', ');
  if (manques) {
    await prevenirPro(p, compte, '⚠️ Stock insuffisant', `Commande ${numeroCommande(p)} : il manque ${manques} dans votre stock. Trouvez l'article, ou touchez « Indisponible » : le client sera remboursé.`);
    await prevenirAdmins(`${compte.name}, commande ${numeroCommande(p)} : il manque ${manques}. À suivre avec le professionnel, ou à rembourser.`, '⚠️ Commande payée, stock insuffisant');
  }
  await prevenirClient(p, '✅ Commande payée', `Commande ${numeroCommande(p)} payée : ${somme(p)}.${livraison ? '' : ` Votre code : ${p.code}. Donnez-le seulement quand vous avez la commande en main.`}`);
  await prevenirAdmins(`${compte.name} — ${contenu(p)} — ${somme(p)}. ${livraison ? `À livrer : ${p.adresse}` : 'Le client vient chercher.'} Voir Admin → Outils → Commandes.`, '📦 Nouvelle commande payée');
}

/** Change l'étape d'une commande si elle est encore dans un des statuts `depuis`. Renvoie la commande, ou null. */
async function changerStatut(id, depuis, vers, raison = null) {
  await preparerVenteMoftal();
  return toutOuRien(sequelize, async () => {
    const [[p]] = await sequelize.query(
      `UPDATE paiements_pro SET statut = :vers, raison = COALESCE(:raison, raison), livre_le = CASE WHEN :vers IN ('livree', 'validee') THEN COALESCE(livre_le, NOW()) ELSE livre_le END
        WHERE id = :id AND genre = 'commande' AND statut IN (:depuis) RETURNING *`,
      { replacements: { id, depuis, vers, raison } });
    if (p) await suivreVenteMoftal(p, vers); // la vente, dans la gestion du pro, suit
    return p || null;
  });
}

/** Le pro a préparé la commande. */
export async function commandePrete(p) {
  const r = await changerStatut(p.id, ['paye'], 'prete');
  if (!r) return false;
  const compte = await compteDe(r);
  if (r.mode_service === 'livraison') await prevenirAdmins(`Commande ${numeroCommande(r)} prête chez ${compte?.name} : à aller chercher.`, '📦 Commande prête');
  else await prevenirClient(r, '📦 Commande prête', `Votre commande ${numeroCommande(r)} est prête chez ${compte?.name}. Montrez votre code en la prenant.`);
  return true;
}

/** Moftal a pris la commande chez le pro : elle part chez le client. */
export async function commandeRecuperee(id) {
  const r = await changerStatut(id, ['paye', 'prete'], 'recuperee');
  if (!r) return false;
  await prevenirClient(r, '🛵 Commande en route', `Votre commande ${numeroCommande(r)} est en route.`);
  return true;
}

/** Commande remise au client. L'argent reste gardé : on attend la vidéo du client. */
export async function commandeLivree(id) {
  const r = await changerStatut(id, ['paye', 'prete', 'recuperee'], 'livree');
  if (!r) return false;
  await prevenirClient(r, '🎥 Confirmez votre commande', `Votre commande ${numeroCommande(r)} est livrée. Faites une vidéo de 3 secondes pour dire que vous l'avez reçue et que vous êtes satisfait. Un problème ? Signalez-le dans « Mes achats » : sans réponse après ${VALIDATION_AUTO_JOURS} jours, le vendeur est payé.`);
  await prevenirPro(r, await compteDe(r), '📦 Commande remise', `Commande ${numeroCommande(r)} remise au client. Votre argent arrive dès qu'il confirme, ou après ${VALIDATION_AUTO_JOURS} jours s'il ne signale aucun problème.`);
  return true;
}

// « debloque_par » d'une commande payée sans réponse du client
const AUTO = 'auto';
const SANS_REPONSE = `id = :id AND statut = 'livree' AND probleme IS NULL AND livre_le <= NOW() - INTERVAL '${VALIDATION_AUTO_JOURS} days'`;

/** Le pro est payé, une seule fois : vidéo du client, décision de l'admin (`par` + raison), ou délai passé. */
async function payerLePro(id, depuis, { video = null, par = null, raison = null }) {
  return toutOuRien(sequelize, async () => {
    // Délai passé : revérifié ligne verrouillée, un problème signalé au même instant garde l'argent
    if (par === AUTO && !(await sequelize.query(`SELECT id FROM paiements_pro WHERE ${SANS_REPONSE} FOR UPDATE`, { replacements: { id }, type: SELECT })).length) return false;
    const r = await changerStatut(id, depuis, 'validee', raison);
    if (!r) return false;
    const compte = await compteDe(r);
    if (!compte) throw new Error(`Compte introuvable pour la commande ${id}`);
    await verserAuPro(r, compte);
    await sequelize.query('UPDATE paiements_pro SET video = COALESCE(:video, video), debloque_par = :par, probleme = NULL WHERE id = :id', { replacements: { id, video, par } });
    apresEnregistrement(async () => {
      await prevenirPro(r, compte, '💰 Paiement reçu', `${par === AUTO ? `Le client n'a signalé aucun problème en ${VALIDATION_AUTO_JOURS} jours pour` : `${par ? 'Moftal' : 'Le client'} a confirmé`} la commande ${numeroCommande(r)} : ${gnf(partDuPro(r))} ajoutés à votre Moftal Pay.`);
      await prevenirClient(r, '✅ Commande confirmée', par === AUTO ? `Sans réponse de votre part en ${VALIDATION_AUTO_JOURS} jours, la commande ${numeroCommande(r)} est terminée et le vendeur est payé.` : `Commande ${numeroCommande(r)} confirmée. Merci !`);
    });
    return true;
  });
}
const EN_COURS = ['paye', 'prete', 'recuperee', 'livree'];
/** En livraison, le client ne confirme qu'une fois la commande en route : avant, l'argent reste gardé. */
export async function validerParClient(id, video) {
  const [[p]] = await sequelize.query('SELECT mode_service FROM paiements_pro WHERE id = :id', { replacements: { id } });
  return payerLePro(id, p?.mode_service === 'livraison' ? ['recuperee', 'livree'] : EN_COURS, { video });
}
export const debloquerParAdmin = (id, par, raison) => payerLePro(id, ['livree'], { par, raison });

/** Une fois par jour : paie les pros dont le client n'a rien répondu et n'a signalé aucun problème. */
export async function payerCommandesSansReponse() {
  await preparerPaiementsPro();
  const attente = await sequelize.query(
    `SELECT id FROM paiements_pro WHERE genre = 'commande' AND ${SANS_REPONSE.replace('id = :id AND ', '')} ORDER BY livre_le`, { type: SELECT });
  let payees = 0;
  for (const { id } of attente) {
    try { if (await payerLePro(id, ['livree'], { par: AUTO })) payees++; }
    catch (e) { console.error(`Paiement automatique de la commande ${id} :`, e.message); } // les autres continuent ; réessayée demain
  }
  if (payees) await prevenirAdmins(`${payees} commande(s) payée(s) aux professionnels : aucun problème signalé en ${VALIDATION_AUTO_JOURS} jours.`, '⏱️ Paiements automatiques');
  return payees;
}

/** Le client signale un problème : l'argent reste gardé, l'admin décide. */
export async function signalerProbleme(id, probleme) {
  const [[r]] = await sequelize.query(
    `UPDATE paiements_pro SET probleme = :probleme WHERE id = :id AND genre = 'commande' AND statut IN (:depuis) RETURNING *`,
    { replacements: { id, probleme, depuis: EN_COURS } });
  if (!r) return false;
  await prevenirAdmins(`Commande ${numeroCommande(r)} — ${r.nom} : ${probleme}`, '⚠️ Problème sur une commande');
  return true;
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
  const r = await toutOuRien(sequelize, async () => {
    const chezLePro = await changerStatut(id, ['paye', 'prete'], 'a_rembourser', raison);
    // Annulée par Moftal avant l'enlèvement : les articles retournent en stock.
    // « Pas disponible » dit par le pro : ils n'existent pas, le stock reste baissé.
    if (chezLePro && parMoftal) await rendreArticles(chezLePro, await compteDe(chezLePro));
    return chezLePro || (parMoftal ? changerStatut(id, ['recuperee', 'livree'], 'a_rembourser', raison) : null);
  });
  if (!r) return false;
  const compte = await compteDe(r);
  await prevenirClient(r, '↩️ Remboursement', `Votre commande ${numeroCommande(r)} est annulée (${raison}). Moftal vous rembourse ${somme(r)}.`);
  if (parMoftal) await prevenirPro(r, compte, '❌ Commande annulée', `Commande ${numeroCommande(r)} annulée par Moftal : ${raison}`);
  else await prevenirAdmins(`${compte?.name} ne peut pas fournir la commande ${numeroCommande(r)} (${raison}). Client à rembourser : ${somme(r)}.`, '↩️ Remboursement à faire');
  return true;
}

export async function commandeRemboursee(id) {
  const r = await changerStatut(id, ['a_rembourser'], 'rembourse');
  if (!r) return false;
  await prevenirClient(r, '✅ Remboursement fait', `Commande ${numeroCommande(r)} : ${somme(r)} vous ont été rendus.`);
  return true;
}

/** Commandes payées pas encore terminées (à livrer, à confirmer ou à rembourser), d'un compte pro ou d'une personne. */
export async function commandesNonTerminees({ compteId = null, numeroH = null }) {
  await preparerPaiementsPro();
  const [r] = await sequelize.query(
    `SELECT COUNT(*)::int AS n FROM paiements_pro p LEFT JOIN professional_accounts a ON a.id = p.pro_account_id
      WHERE p.genre = 'commande' AND p.statut IN ('paye', 'prete', 'recuperee', 'livree', 'a_rembourser')
        AND (p.pro_account_id::text = :compteId OR p.payeur = :numeroH OR a.owner_numero_h = :numeroH)`,
    { replacements: { compteId: compteId && String(compteId), numeroH }, type: SELECT });
  return r.n;
}
