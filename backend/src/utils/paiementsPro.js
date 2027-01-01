// Paiement d'un client à un établissement (site vitrine), versé sur son Moftal Pay Pro.
//   • commande : le client paie en commandant ; les prix viennent toujours de la gestion ;
//   • service  : soin, prestation… payé après coup, seulement par un client déjà connu.
// Le pro reçoit 100 % du montant ; la commission de 1 % est prise au retrait.
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import { formuleAvecMoftalPay } from './compteMoftalPayPro.js';
import { SECTEURS } from './liensEtablissement.js';
import { estMembreEcoleDeLaGestion } from './accesEmployes.js';

const SELECT = sequelize.QueryTypes.SELECT;
export const MONTANT_MIN = 1000;
export const MONTANT_MAX = 50_000_000;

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

/**
 * Paiement confirmé : marqué payé et versé au pro. À appeler dans la transaction du
 * déblocage (payment.js) : tout est enregistré ensemble, ou rien. Renvoie la fiche payée.
 */
export async function crediterPaiementPro(payment) {
  await preparerPaiementsPro();
  const [[p]] = await sequelize.query(
    `UPDATE paiements_pro SET statut = 'paye', paye_le = NOW(), tx_ref = :ref WHERE id = :id AND statut = 'a_payer' RETURNING *`,
    { replacements: { id: payment.relatedId, ref: payment.txRef } });
  // Visible par l'admin dans « Paiements à traiter »
  if (!p) throw new Error(`DOUBLE PAIEMENT à rembourser : paiement ${payment.relatedId} déjà fait`);
  const montant = Number(p.montant);
  if (Math.round(Number(payment.amount)) !== montant) throw new Error(`Montant différent pour le paiement ${p.id}`);
  const compte = await ProfessionalAccount.findByPk(p.pro_account_id);
  if (!compte) throw new Error(`Établissement introuvable pour le paiement ${p.id}`);
  await ProfessionalWallet.findOrCreate({
    where: { proAccountId: compte.id },
    defaults: { ownerNumeroH: compte.ownerNumeroH, nomPro: compte.name, typePro: compte.type },
  });
  // Ajout fait par la base : deux paiements au même instant s'additionnent toujours
  await sequelize.query(
    'UPDATE professional_wallets SET solde = solde + :m, total_recu = total_recu + :m, updated_at = NOW() WHERE pro_account_id = :id',
    { replacements: { m: montant, id: compte.id } });
  return { paiement: p, compte };
}
