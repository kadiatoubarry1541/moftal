/**
 * Gestion Interne — Entreprise de Production (usine, atelier, transformation)
 * Préfixe : /api/producer-mgmt/:tenantCode
 * Tables   : producer_products, producer_lots, producer_orders, producer_staff
 */

import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { sortirDuStock } from '../utils/articlesVente.js';
import express from 'express';
import { garderVenteMoftal, refusVenteMoftal } from '../services/versGestion.js';
import { suivreProduitsDansEchange, suivreStockDansEchange } from '../services/syncEchange.js';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { ajouterRouteRapport } from '../utils/routeRapport.js';
import { ajouterRoutesModifier } from '../utils/routeModifier.js';
import { avecAccesEmployes, ajouterRoutesAccesEmployes } from '../utils/accesEmployes.js';
import { ajouterRouteParametres } from '../utils/routeParametres.js';

const router = express.Router();
// Produits ajoutés ici → visibles aussi dans la page Échange
router.use('/:tenantCode/products', suivreProduitsDansEchange('producer_products'));
router.use(['/:tenantCode/orders', '/:tenantCode/lots'], suivreStockDansEchange('producer_products'));

// Employés autorisés par le propriétaire (voir utils/accesEmployes.js)
const verifyTenant = avecAccesEmployes(verifyTenantProprietaire);

async function verifyTenantProprietaire(req, res, next) {
  const { tenantCode } = req.params;
  const role = req.user?.role || '';
  const isAdminUser = !!(req.user?.isMasterAdmin || role === 'admin' || role === 'super-admin');
  try {
    if (isAdminUser) {
      const [tenant] = await sequelize.query(
        `SELECT * FROM management_tenants WHERE tenant_code=:code LIMIT 1`,
        { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
      );
      req.tenant = tenant || { tenant_code: tenantCode, name: 'Producteur Admin', type: 'producer', owner_numero_h: 'ADMIN-G7', is_active: true };
      return next();
    }
    const [tenant] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code=:code AND owner_numero_h=:n LIMIT 1`,
      { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(403).json({ success: false, message: 'Accès refusé à cet espace producteur.' });
    req.tenant = tenant;
    return enforceGestionAccess(req, res, next);
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

// ─── INFO ─────────────────────────────────────────────────────────────────────
router.get('/:tenantCode/info', authenticate, verifyTenant, (req, res) => {
  res.json({ success: true, tenant: req.tenant });
});
ajouterRouteParametres(router, [authenticate, verifyTenant]);

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
router.get('/:tenantCode/dashboard', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT }).then(r => r[0]).catch(() => ({ c: 0, t: 0 }));
    const [products, activeLots, pendingOrders, staff, caMonth, recentOrders] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM producer_products WHERE tenant_code=:code AND is_active=true`, { code }),
      q(`SELECT COUNT(*) as c FROM producer_lots WHERE tenant_code=:code AND statut IN ('en_attente','en_cours')`, { code }),
      q(`SELECT COUNT(*) as c FROM producer_orders WHERE tenant_code=:code AND statut IN ('en_attente','en_production')`, { code }),
      q(`SELECT COUNT(*) as c FROM producer_staff WHERE tenant_code=:code AND is_active=true`, { code }),
      q(`SELECT COALESCE(SUM(montant_total),0) as t FROM producer_orders WHERE tenant_code=:code AND statut='livre' AND EXTRACT(MONTH FROM date_livraison)=EXTRACT(MONTH FROM CURRENT_DATE) AND EXTRACT(YEAR FROM date_livraison)=EXTRACT(YEAR FROM CURRENT_DATE)`, { code }),
      sequelize.query(`SELECT po.*, pp.nom as produit_nom FROM producer_orders po LEFT JOIN producer_products pp ON po.product_id=pp.id AND pp.tenant_code=po.tenant_code WHERE po.tenant_code=:code ORDER BY po.created_at DESC LIMIT 5`, { replacements: { code }, type: sequelize.QueryTypes.SELECT }).catch(() => []),
    ]);
    res.json({ success: true, totalProducts: +(products.c||0), lotsEnCours: +(activeLots.c||0), commandesEnAttente: +(pendingOrders.c||0), totalStaff: +(staff.c||0), caCeMois: +(caMonth.t||0), recentOrders });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PRODUITS ─────────────────────────────────────────────────────────────────
router.get('/:tenantCode/products', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(`SELECT * FROM producer_products WHERE tenant_code=:code AND is_active=true ORDER BY nom`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, products: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/products', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, categorie, unite, prix_unitaire, stock, description } = req.body;
    if (!nom) return res.status(400).json({ success: false, message: 'Nom requis.' });
    const [row] = await sequelize.query(
      `INSERT INTO producer_products (tenant_code,nom,categorie,unite,prix_unitaire,stock,description) VALUES (:code,:nom,:cat,:unite,:prix,:stock,:desc) RETURNING *`,
      { replacements: { code: req.params.tenantCode, nom, cat:categorie||'Général', unite:unite||'kg', prix:+(prix_unitaire||0), stock:+(stock||0), desc:description||'' }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, product: row });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/products/:id/stock', authenticate, verifyTenant, async (req, res) => {
  try {
    const { delta } = req.body;
    if (!Number.isFinite(+delta)) return res.status(400).json({ success: false, message: 'Quantité invalide.' });
    await sequelize.query(`UPDATE producer_products SET stock=GREATEST(0,stock+:delta) WHERE id=:id AND tenant_code=:code`, { replacements: { delta:+delta, id:req.params.id, code:req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/products/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`UPDATE producer_products SET is_active=false WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── LOTS DE PRODUCTION ───────────────────────────────────────────────────────
router.get('/:tenantCode/lots', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(`SELECT pl.*, pp.nom as produit_nom FROM producer_lots pl LEFT JOIN producer_products pp ON pl.product_id=pp.id AND pp.tenant_code=pl.tenant_code WHERE pl.tenant_code=:code ORDER BY pl.date_debut DESC LIMIT 2000`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, lots: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/lots', authenticate, verifyTenant, async (req, res) => {
  try {
    const { product_id, quantite_prevue, date_debut, date_fin_prevue, notes } = req.body;
    if (!product_id || !quantite_prevue) return res.status(400).json({ success: false, message: 'Produit et quantité requis.' });
    const [row] = await sequelize.query(
      `INSERT INTO producer_lots (tenant_code,product_id,quantite_prevue,date_debut,date_fin_prevue,notes) VALUES (:code,:pid,:qte,:debut,:fin,:notes) RETURNING *`,
      { replacements: { code: req.params.tenantCode, pid:+product_id, qte:+quantite_prevue, debut:date_debut||new Date(), fin:date_fin_prevue||null, notes:notes||'' }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, lot: row });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/lots/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut, quantite_produite } = req.body;
    const updates = [];
    const rep = { id: req.params.id, code: req.params.tenantCode };
    if (statut) { updates.push('statut=:statut'); rep.statut = statut; }
    if (quantite_produite != null) { updates.push('quantite_produite=:qte'); rep.qte = +quantite_produite; }
    if (statut === 'termine') updates.push('date_fin_reelle=NOW()');
    if (!updates.length) return res.json({ success: true });
    // Un lot terminé n'ajoute sa production au stock qu'une seule fois
    // (un double clic ou un nouvel envoi ne la compte pas deux fois).
    const dejaTermine = statut === 'termine' ? ` AND statut IS DISTINCT FROM 'termine'` : '';
    const resultat = await sequelize.transaction(async (t) => {
      const [lignes] = await sequelize.query(
        `UPDATE producer_lots SET ${updates.join(',')} WHERE id=:id AND tenant_code=:code${dejaTermine} RETURNING product_id`,
        { replacements: rep, transaction: t }
      );
      const lot = lignes?.[0];
      if (!lot) return statut === 'termine' ? 'deja' : 'introuvable';
      if (statut === 'termine' && quantite_produite && lot.product_id) {
        await sequelize.query(`UPDATE producer_products SET stock=stock+:qte WHERE id=:pid AND tenant_code=:code`, { replacements: { qte:+quantite_produite, pid:lot.product_id, code:req.params.tenantCode }, transaction: t });
      }
      return 'ok';
    });
    if (resultat === 'deja') {
      const [existe] = await sequelize.query(`SELECT id FROM producer_lots WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
      if (existe) return res.status(400).json({ success: false, message: 'Ce lot est déjà terminé.' });
    }
    if (resultat !== 'ok') return res.status(404).json({ success: false, message: 'Lot introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── COMMANDES ────────────────────────────────────────────────────────────────
router.get('/:tenantCode/orders', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(`SELECT po.*, pp.nom as produit_nom FROM producer_orders po LEFT JOIN producer_products pp ON po.product_id=pp.id AND pp.tenant_code=po.tenant_code WHERE po.tenant_code=:code ORDER BY po.created_at DESC LIMIT 2000`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, orders: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/orders', authenticate, verifyTenant, async (req, res) => {
  try {
    const { client_nom, client_telephone, product_id, quantite, montant_total, date_livraison_prevue, notes } = req.body;
    if (!client_nom || !product_id || !quantite) return res.status(400).json({ success: false, message: 'Client, produit et quantité requis.' });
    const [row] = await sequelize.query(
      `INSERT INTO producer_orders (tenant_code,client_nom,client_telephone,product_id,quantite,montant_total,date_livraison_prevue,notes) VALUES (:code,:cnom,:ctel,:pid,:qte,:total,:dliv,:notes) RETURNING *`,
      { replacements: { code: req.params.tenantCode, cnom:client_nom, ctel:client_telephone||'', pid:+product_id, qte:+quantite, total:+(montant_total||0), dliv:date_livraison_prevue||null, notes:notes||'' }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, order: row });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

export const preparerSortiCommande = () => uneSeuleFois('producer-management:sorti', () => sequelize.query('ALTER TABLE producer_orders ADD COLUMN IF NOT EXISTS sorti NUMERIC(12,2)'));

/** Change le statut d'une commande et le stock avec ; faux si elle n'existe pas. */
export async function changerStatutCommande(code, id, statut) {
  // Quantité vraiment sortie du stock à la livraison (vide sur les anciennes commandes)
  await preparerSortiCommande();
  const rep = { id, code, statut };
  let q = `UPDATE producer_orders SET statut=:statut`;
  if (statut === 'livre') q += ",date_livraison=CASE WHEN statut='livre' THEN COALESCE(date_livraison,NOW()) ELSE NOW() END";
  q += ` WHERE id=:id AND tenant_code=:code`;
  // Commande livrée : la quantité sort du stock, une seule fois, avec le changement de statut
  return sequelize.transaction(async (t) => {
    const [avant] = await sequelize.query(
      `SELECT statut, product_id, quantite, sorti FROM producer_orders WHERE id=:id AND tenant_code=:code FOR UPDATE`,
      { replacements: { id, code }, type: sequelize.QueryTypes.SELECT, transaction: t }
    );
    if (!avant) return false;
    await sequelize.query(q, { replacements: rep, transaction: t });
    if (statut === 'livre' && avant.statut !== 'livre' && avant.product_id) {
      const sorti = await sortirDuStock('producer_products', { id: avant.product_id, code, quantite: avant.quantite }, t);
      await sequelize.query(`UPDATE producer_orders SET sorti=:sorti WHERE id=:id AND tenant_code=:code`, { replacements: { sorti, id, code }, transaction: t });
    }
    // Livraison annulée ou remise en attente : la quantité sortie revient au stock
    if (statut !== 'livre' && avant.statut === 'livre' && avant.product_id) {
      await sequelize.query(
        `UPDATE producer_products SET stock=stock+:qte WHERE id=:pid AND tenant_code=:code`,
        { replacements: { qte: +(avant.sorti ?? avant.quantite) || 0, pid: avant.product_id, code }, transaction: t }
      );
    }
    return true;
  });
}

router.patch('/:tenantCode/orders/:id', authenticate, verifyTenant, garderVenteMoftal('producer_orders'), async (req, res) => {
  try {
    const { statut } = req.body;
    if (!statut) return res.status(400).json({ success: false, message: 'Statut requis.' });
    const trouvee = await changerStatutCommande(req.params.tenantCode, req.params.id, statut);
    if (!trouvee) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PERSONNEL ────────────────────────────────────────────────────────────────
router.get('/:tenantCode/staff', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(`SELECT * FROM producer_staff WHERE tenant_code=:code AND is_active=true ORDER BY nom`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, staff: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/staff', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, poste, telephone, salaire } = req.body;
    if (!nom) return res.status(400).json({ success: false, message: 'Nom requis.' });
    const [row] = await sequelize.query(
      `INSERT INTO producer_staff (tenant_code,nom,prenom,poste,telephone,salaire) VALUES (:code,:nom,:prenom,:poste,:tel,:sal) RETURNING *`,
      { replacements: { code: req.params.tenantCode, nom, prenom:prenom||'', poste:poste||'Ouvrier', tel:telephone||'', sal:+(salaire||0) }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, staff: row });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/staff/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`UPDATE producer_staff SET is_active=false WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── ANNONCES ─────────────────────────────────────────────────────────────────
router.get('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(`SELECT * FROM producer_announcements WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 500`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, announcements: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const { titre, contenu, type } = req.body;
    if (!titre || !contenu) return res.status(400).json({ success: false, message: 'Titre et contenu requis.' });
    const [row] = await sequelize.query(
      `INSERT INTO producer_announcements (tenant_code,titre,contenu,type) VALUES (:code,:titre,:contenu,:type) RETURNING *`,
      { replacements: { code: req.params.tenantCode, titre, contenu, type:type||'general' }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, announcement: row });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/announcements/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM producer_announcements WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ── Modifier une fiche ──
ajouterRoutesModifier(router, [authenticate, verifyTenant], {
  'products': { table: 'producer_products', colonnes: ['nom', 'categorie', 'unite', 'prix_unitaire', 'stock', 'description'], obligatoires: ['nom'] },
  'lots': { table: 'producer_lots', colonnes: ['quantite_prevue', 'date_debut', 'date_fin_prevue', 'notes'], obligatoires: ['quantite_prevue'] },
  'orders': { table: 'producer_orders', colonnes: ['client_nom', 'client_telephone', 'quantite', 'montant_total', 'date_livraison_prevue', 'notes'], obligatoires: ['client_nom', 'quantite'],
    // Commande livrée : la quantité est déjà sortie du stock, elle ne change plus
    verifier: async ({ id, code, quantite }) => {
      const refus = await refusVenteMoftal('producer_orders', id, code);
      if (refus) return refus;
      if (quantite === undefined) return null;
      const [c] = await sequelize.query('SELECT statut, quantite FROM producer_orders WHERE id=:id AND tenant_code=:code',
        { replacements: { id, code }, type: sequelize.QueryTypes.SELECT });
      return c?.statut === 'livre' && +c.quantite !== +quantite ? 'Commande déjà livrée : sa quantité ne peut plus changer.' : null;
    } },
  'staff': { table: 'producer_staff', colonnes: ['nom', 'prenom', 'poste', 'telephone', 'salaire'], obligatoires: ['nom'] },
  'announcements': { table: 'producer_announcements', colonnes: ['titre', 'contenu', 'type'], obligatoires: ['titre', 'contenu'] },
});

// ── Rapport du mois (recettes, dépenses, bénéfice) ──
ajouterRouteRapport(router, [authenticate, verifyTenant], {
  recettes: [{ label: 'Commandes livrées', table: 'producer_orders', montant: 'montant_total', date: 'COALESCE(date_livraison, created_at)', where: "statut = 'livre'" }],
});

// ── Accès des employés (géré par le propriétaire uniquement) ──
ajouterRoutesAccesEmployes(router, [authenticate, verifyTenantProprietaire]);

export default router;
