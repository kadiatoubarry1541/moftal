import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { ajouterRouteRapport } from '../utils/routeRapport.js';
import { ajouterRoutesModifier, ajouterRoutesSupprimer } from '../utils/routeModifier.js';
import { avecAccesEmployes, ajouterRoutesAccesEmployes } from '../utils/accesEmployes.js';
import { ajouterRouteParametres } from '../utils/routeParametres.js';
import { photoDepuisFormulaire } from '../services/fichiersBase.js';
import { noterEncaissement, preparerEncaissements, tableEncaissements } from '../utils/encaissements.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';

const router = express.Router();

// « montant » = le loyer dû ; « montant_paye » = l'argent vraiment reçu (un loyer
// « partiel » comptait pour 0, et un loyer en attente ne pouvait jamais être réglé).
const preparerLoyers = () => uneSeuleFois('immo-management:montant_paye', async () => {
  await preparerEncaissements();
  await sequelize.query(`
    ALTER TABLE immo_payments ADD COLUMN IF NOT EXISTS montant_paye NUMERIC(15,2);
    UPDATE immo_payments SET montant_paye = CASE WHEN statut='paye' THEN montant ELSE 0 END WHERE montant_paye IS NULL;
  `);
});
router.use(async (req, res, next) => {
  try { await preparerLoyers(); next(); } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
const LOYERS_ENCAISSES = tableEncaissements('immo_payments', 'f.date_paiement');

// Vérifie qu'un bien / un locataire appartient bien à CET établissement avant de
// l'utiliser (sinon on pourrait rattacher les données d'une autre agence).
// Renvoie un message d'erreur, ou null si tout est correct (ou si l'id est vide).
async function verifierAppartenance(code, { property_id, tenant_id }) {
  if (property_id) {
    const [p] = await sequelize.query(
      `SELECT id FROM immo_properties WHERE id=:id AND tenant_code=:code LIMIT 1`,
      { replacements: { id: property_id, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (!p) return 'Bien introuvable dans cet établissement.';
  }
  if (tenant_id) {
    const [t] = await sequelize.query(
      `SELECT id FROM immo_tenants WHERE id=:id AND tenant_code=:code LIMIT 1`,
      { replacements: { id: tenant_id, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (!t) return 'Locataire introuvable dans cet établissement.';
  }
  return null;
}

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
      req.tenant = tenant || { tenant_code: tenantCode, name: 'Immobilier Admin', type: 'immobilier', owner_numero_h: 'ADMIN-G7', is_active: true };
      return next();
    }
    const [tenant] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code=:code AND owner_numero_h=:n LIMIT 1`,
      { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(403).json({ success: false, message: 'Accès refusé à cet espace immobilier.' });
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
    // Une erreur SQL remonte (500) : jamais de faux « 0 » affiché.
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT })
      .then(r => r[0] || {});

    const [total, vacants, loyes, impayes, maintenance, annonces, recent] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM immo_properties WHERE tenant_code=:code`, { code }),
      q(`SELECT COUNT(*) as c FROM immo_properties WHERE tenant_code=:code AND statut='vacant'`, { code }),
      q(`SELECT COALESCE(SUM(montant),0) as t FROM ${LOYERS_ENCAISSES} WHERE tenant_code=:code AND date_encaisse >= date_trunc('month', CURRENT_DATE) AND date_encaisse < date_trunc('month', CURRENT_DATE) + interval '1 month'`, { code }),
      // Loyers non soldés (« partiel » ou « en attente ») : ce qui reste à recevoir
      q(`SELECT COUNT(*) as c, COALESCE(SUM(montant-montant_paye),0) as t FROM immo_payments WHERE tenant_code=:code AND statut <> 'paye'`, { code }),
      q(`SELECT COUNT(*) as c FROM immo_maintenance WHERE tenant_code=:code AND statut='en_cours'`, { code }),
      q(`SELECT COUNT(*) as c FROM immo_announcements WHERE tenant_code=:code`, { code }),
      sequelize.query(`SELECT p.*, t.nom as locataire_nom FROM immo_payments p LEFT JOIN immo_tenants t ON p.tenant_id=t.id AND t.tenant_code=p.tenant_code WHERE p.tenant_code=:code ORDER BY p.date_paiement DESC LIMIT 5`, { replacements: { code }, type: sequelize.QueryTypes.SELECT }),
    ]);

    res.json({
      success: true,
      totalProperties: +(total.c || 0),
      propertiesVacantes: +(vacants.c || 0),
      loyersMois: +(loyes.t || 0),
      loyersOccupes: +(total.c || 0) - +(vacants.c || 0),
      loyersNonPayes: +(impayes.c || 0),
      loyersNonPayesMontant: +(impayes.t || 0),
      maintenanceEnCours: +(maintenance.c || 0),
      totalAnnouncements: +(annonces.c || 0),
      recentPayments: recent,
    });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PROPRIÉTÉS ───────────────────────────────────────────────────────────────
// Photo ou vidéo de chaque bien (affichée sur le site : les clients choisissent en voyant)
let colonnesMediaBien = null;
export const preparerMediaBien = () => (colonnesMediaBien ||= sequelize.query(`ALTER TABLE immo_properties ADD COLUMN IF NOT EXISTS image_url TEXT`)
  .then(() => sequelize.query(`ALTER TABLE immo_properties ADD COLUMN IF NOT EXISTS video_url TEXT`))
  .then(() => sequelize.query(`ALTER TABLE immo_properties ADD COLUMN IF NOT EXISTS images JSONB`))
  .catch((e) => { colonnesMediaBien = null; throw e; }));

router.get('/:tenantCode/properties', authenticate, verifyTenant, async (req, res) => {
  try {
    await preparerMediaBien();
    const rows = await sequelize.query(
      `SELECT * FROM immo_properties WHERE tenant_code=:code ORDER BY created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, properties: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/properties', authenticate, verifyTenant, async (req, res) => {
  try {
    const { type_bien, ville, surface, nb_pieces, loyer_mensuel, charges, statut, description } = req.body;
    const code = req.params.tenantCode;
    // Les photos (jusqu'à 6) ou la vidéo sont choisies à l'ajout : seules obligatoires
    const video = /^https?:\/\//.test(String(req.body.video_url || '')) ? String(req.body.video_url).slice(0, 1000) : null;
    const envoyees = (Array.isArray(req.body.images) ? req.body.images : req.body.image ? [req.body.image] : []).filter(Boolean).slice(0, 6);
    const images = [];
    for (const photo of envoyees) {
      const url = await photoDepuisFormulaire(photo, { proprietaire: code, usage: 'photo-bien' });
      if (!url) return res.status(400).json({ success: false, message: 'Une photo du bien est illisible. Essayez une autre photo.' });
      images.push(url);
    }
    const image = images[0] || null;
    if (!image && !video) return res.status(400).json({ success: false, message: 'Ajoutez une photo ou une vidéo du bien.' });
    const type = String(type_bien || 'appartement').slice(0, 100);
    const adresse = String(req.body.adresse || '').trim().slice(0, 255);
    // Sans nom : le type du bien (et son adresse) en tient lieu
    const nom = String(req.body.nom || '').trim().slice(0, 255)
      || `${type.charAt(0).toUpperCase()}${type.slice(1)}${adresse ? ` — ${adresse}` : ''}`.slice(0, 255);
    const prix = Number(loyer_mensuel);
    await preparerMediaBien();
    const [rows] = await sequelize.query(
      `INSERT INTO immo_properties (tenant_code,nom,type_bien,adresse,ville,surface,nb_pieces,loyer_mensuel,charges,statut,description,image_url,images,video_url) VALUES(:code,:nom,:type,:adresse,:ville,:surface,:pieces,:loyer,:charges,:statut,:desc,:image,:images::jsonb,:video) RETURNING *`,
      { replacements: { code, nom, type, adresse, ville: ville || '', surface: surface || null, pieces: nb_pieces || null, loyer: Number.isFinite(prix) && prix > 0 ? prix : 0, charges: charges || 0, statut: statut || 'vacant', desc: description || null, image, images: JSON.stringify(images), video } }
    );
    res.json({ success: true, property: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/properties/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    await sequelize.query(
      `UPDATE immo_properties SET statut=:statut WHERE id=:id AND tenant_code=:code`,
      { replacements: { statut, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/properties/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`UPDATE immo_tenants SET property_id=NULL WHERE property_id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    await sequelize.query(`DELETE FROM immo_properties WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PRÉ-DEMANDES REÇUES DU SITE ──────────────────────────────────────────────
// Le visiteur choisit un ou plusieurs biens sur le site et envoie sa demande
// (visite, location, achat) : elle arrive ici, comme une commande.
let tableDemandes = null;
export const preparerDemandesImmo = () => (tableDemandes ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS "immo_demandes" (
    "id"               SERIAL PRIMARY KEY,
    "tenant_code"      VARCHAR(50) NOT NULL,
    "client_nom"       VARCHAR(255) NOT NULL,
    "client_telephone" VARCHAR(50) NOT NULL,
    "type_demande"     VARCHAR(20) DEFAULT 'visite',
    "message"          TEXT,
    "biens"            JSONB NOT NULL DEFAULT '[]',
    "statut"           VARCHAR(20) DEFAULT 'nouvelle',
    "created_at"       TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_immo_demandes_tenant ON "immo_demandes" ("tenant_code", "created_at");
`).catch((e) => { tableDemandes = null; throw e; }));
const STATUTS_DEMANDE = ['nouvelle', 'traitee', 'annulee'];

router.get('/:tenantCode/demandes', authenticate, verifyTenant, async (req, res) => {
  try {
    await preparerDemandesImmo();
    const rows = await sequelize.query(
      `SELECT * FROM immo_demandes WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 2000`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, demandes: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/demandes/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const statut = req.body?.statut;
    if (!STATUTS_DEMANDE.includes(statut)) return res.status(400).json({ success: false, message: 'Statut invalide.' });
    await preparerDemandesImmo();
    const [rows] = await sequelize.query(
      `UPDATE immo_demandes SET statut=:statut WHERE id=:id AND tenant_code=:code RETURNING id`,
      { replacements: { statut, id: req.params.id, code: req.params.tenantCode } }
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Demande introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── LOCATAIRES ───────────────────────────────────────────────────────────────
router.get('/:tenantCode/tenants', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT t.*, p.nom as property_nom FROM immo_tenants t LEFT JOIN immo_properties p ON t.property_id=p.id AND p.tenant_code=t.tenant_code WHERE t.tenant_code=:code ORDER BY t.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, tenants: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/tenants', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, telephone, email, cni, property_id, date_entree, loyer, caution } = req.body;
    const code = req.params.tenantCode;
    const erreur = await verifierAppartenance(code, { property_id });
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    if (!String(nom || '').trim()) return res.status(400).json({ success: false, message: 'Nom du locataire requis.' });
    await sequelize.query(
      `INSERT INTO immo_tenants (tenant_code,nom,prenom,telephone,email,cni,property_id,date_entree,loyer,caution) VALUES(:code,:nom,:prenom,:tel,:email,:cni,:prop,:entree,:loyer,:caution)`,
      { replacements: { code, nom, prenom: prenom || '', tel: telephone || '', email: email || null, cni: cni || null, prop: property_id || null, entree: date_entree || null, loyer: loyer || 0, caution: caution || 0 } }
    );
    if (property_id) {
      await sequelize.query(`UPDATE immo_properties SET statut='occupe' WHERE id=:id AND tenant_code=:code`, { replacements: { id: property_id, code } });
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Le locataire change de bien (ou n'en a plus) : l'ancien se libère, le nouveau devient occupé
router.put('/:tenantCode/tenants/:id/bien', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const bien = req.body?.property_id || null;
    const erreur = await verifierAppartenance(code, { property_id: bien });
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    const change = await sequelize.transaction(async (transaction) => {
      const [loc] = await sequelize.query(`SELECT property_id FROM immo_tenants WHERE id=:id AND tenant_code=:code FOR UPDATE`, { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction });
      if (!loc) return false;
      await sequelize.query(`UPDATE immo_tenants SET property_id=:bien WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code, bien }, transaction });
      if (loc.property_id && +loc.property_id !== +bien) {
        await sequelize.query(
          `UPDATE immo_properties SET statut='vacant' WHERE id=:id AND tenant_code=:code
             AND NOT EXISTS (SELECT 1 FROM immo_tenants WHERE property_id=:id AND tenant_code=:code)`,
          { replacements: { id: loc.property_id, code }, transaction }
        );
      }
      if (bien) await sequelize.query(`UPDATE immo_properties SET statut='occupe' WHERE id=:id AND tenant_code=:code`, { replacements: { id: bien, code }, transaction });
      return true;
    });
    if (!change) return res.status(404).json({ success: false, message: 'Locataire introuvable dans cet établissement.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/tenants/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const [loc] = await sequelize.query(`SELECT property_id FROM immo_tenants WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    await sequelize.query(`DELETE FROM immo_tenants WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    if (loc?.property_id) {
      // Le bien n'est libre que s'il n'a plus aucun locataire
      await sequelize.query(
        `UPDATE immo_properties SET statut='vacant' WHERE id=:id AND tenant_code=:code
           AND NOT EXISTS (SELECT 1 FROM immo_tenants WHERE property_id=:id AND tenant_code=:code)`,
        { replacements: { id: loc.property_id, code: req.params.tenantCode } }
      );
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PAIEMENTS LOYERS ─────────────────────────────────────────────────────────
router.get('/:tenantCode/payments', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT p.*, t.nom as locataire_nom, t.prenom as locataire_prenom, t.telephone as locataire_tel, pr.nom as property_nom FROM immo_payments p LEFT JOIN immo_tenants t ON p.tenant_id=t.id AND t.tenant_code=p.tenant_code LEFT JOIN immo_properties pr ON p.property_id=pr.id AND pr.tenant_code=p.tenant_code WHERE p.tenant_code=:code ORDER BY p.date_paiement DESC LIMIT 2000`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, payments: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/payments', authenticate, verifyTenant, async (req, res) => {
  try {
    const { tenant_id, property_id, mois_concerne, type_paiement, notes } = req.body;
    const montant = Number(req.body.montant);
    if (!(montant > 0)) return res.status(400).json({ success: false, message: 'Indiquez le montant du paiement.' });
    const statut = req.body.statut || 'paye';
    if (!['paye', 'partiel', 'en_attente'].includes(statut)) return res.status(400).json({ success: false, message: 'Statut invalide.' });
    const recu = statut === 'paye' ? montant : statut === 'partiel' ? Number(req.body.montant_recu) : 0;
    if (statut === 'partiel' && !(recu > 0 && recu < montant)) return res.status(400).json({ success: false, message: 'Indiquez la somme déjà reçue (moins que le loyer).' });
    const code = req.params.tenantCode;
    const erreur = await verifierAppartenance(code, { property_id, tenant_id });
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    await sequelize.query(
      `INSERT INTO immo_payments (tenant_code,tenant_id,property_id,montant,montant_paye,mois_concerne,type_paiement,statut,notes) VALUES(:code,:tid,:pid,:montant,:recu,:mois,:type,:statut,:notes)`,
      { replacements: { code, tid: tenant_id || null, pid: property_id || null, montant, recu, mois: mois_concerne || null, type: type_paiement || 'especes', statut, notes: notes || null } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Change un loyer et note l'argent reçu à sa date : ensemble, ou rien.
// `calcul(avant)` renvoie { refus } ou { montant, paye, champs }.
async function changerLoyer(req, res, calcul) {
  try {
    const { id, tenantCode: code } = req.params;
    const r = await sequelize.transaction(async (t) => {
      const [avant] = await sequelize.query(`SELECT * FROM immo_payments WHERE id=:id AND tenant_code=:code FOR UPDATE`,
        { replacements: { id, code }, type: sequelize.QueryTypes.SELECT, transaction: t });
      if (!avant) return { statut: 404, refus: 'Élément introuvable.' };
      const { refus, montant, paye, type, mois, notes } = calcul(avant);
      if (refus) return { statut: 400, refus };
      const nouveau = paye > +avant.montant_paye;
      const [[item]] = await sequelize.query(
        `UPDATE immo_payments SET montant=:montant, montant_paye=:paye, type_paiement=:type, mois_concerne=:mois, notes=:notes,
           statut=:statut, date_paiement=CASE WHEN :nouveau AND statut<>'paye' THEN NOW() ELSE date_paiement END
         WHERE id=:id AND tenant_code=:code RETURNING *`,
        { replacements: { id, code, montant, paye, type, mois, notes, nouveau, statut: paye >= montant ? 'paye' : paye > 0 ? 'partiel' : 'en_attente' }, transaction: t });
      const [note] = await sequelize.query(`SELECT 1 AS ok FROM gestion_encaissements WHERE tenant_code=:code AND source='immo_payments' AND source_id=:id LIMIT 1`,
        { replacements: { id, code }, type: sequelize.QueryTypes.SELECT, transaction: t });
      // Loyer payé en une fois, montant corrigé : la correction garde la date du paiement
      if (note || avant.statut !== 'paye') await noterEncaissement(t, { code, source: 'immo_payments', id, avant: avant.montant_paye, dateAvant: avant.date_paiement, apres: paye });
      return { item };
    });
    if (r.refus) return res.status(r.statut).json({ success: false, message: r.refus });
    res.json({ success: true, item: r.item });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

// Argent reçu pour un loyer en attente ou partiel (jamais plus que ce qui reste)
router.put('/:tenantCode/payments/:id/encaisser', authenticate, verifyTenant, (req, res) => changerLoyer(req, res, (p) => {
  const reste = +p.montant - +p.montant_paye;
  if (!(reste > 0)) return { refus: 'Ce loyer est déjà payé.' };
  const recu = Number(req.body?.montant);
  if (!(recu > 0)) return { refus: 'Indiquez la somme reçue.' };
  return { montant: p.montant, paye: +p.montant_paye + Math.min(recu, reste), type: p.type_paiement, mois: p.mois_concerne, notes: p.notes };
}));

router.put('/:tenantCode/payments/:id', authenticate, verifyTenant, (req, res) => changerLoyer(req, res, (p) => {
  const b = req.body || {};
  const montant = b.montant === undefined ? +p.montant : Number(b.montant);
  if (!(montant > 0)) return { refus: 'Remplissez le montant.' };
  const paye = p.statut === 'paye' ? montant : +p.montant_paye;
  if (paye > montant) return { refus: 'Le loyer ne peut pas être plus petit que la somme déjà reçue.' };
  return { montant, paye, type: b.type_paiement || p.type_paiement, mois: b.mois_concerne === undefined ? p.mois_concerne : b.mois_concerne || null, notes: b.notes === undefined ? p.notes : b.notes || null };
}));

// ─── MAINTENANCE ──────────────────────────────────────────────────────────────
router.get('/:tenantCode/maintenance', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT m.*, p.nom as property_nom FROM immo_maintenance m LEFT JOIN immo_properties p ON m.property_id=p.id AND p.tenant_code=m.tenant_code WHERE m.tenant_code=:code ORDER BY m.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, maintenance: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/maintenance', authenticate, verifyTenant, async (req, res) => {
  try {
    const { property_id, titre, description, type_intervention, priorite, cout_estime } = req.body;
    const code = req.params.tenantCode;
    const erreur = await verifierAppartenance(code, { property_id });
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    await sequelize.query(
      `INSERT INTO immo_maintenance (tenant_code,property_id,titre,description,type_intervention,priorite,cout_estime,statut) VALUES(:code,:pid,:titre,:desc,:type,:prio,:cout,'en_cours')`,
      { replacements: { code, pid: property_id || null, titre, desc: description || '', type: type_intervention || 'reparation', prio: priorite || 'normale', cout: cout_estime || 0 } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/maintenance/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    await sequelize.query(
      `UPDATE immo_maintenance SET statut=:statut WHERE id=:id AND tenant_code=:code`,
      { replacements: { statut, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── ANNONCES ─────────────────────────────────────────────────────────────────
router.get('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT * FROM immo_announcements WHERE tenant_code=:code ORDER BY created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, announcements: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const { titre, contenu, type } = req.body;
    await sequelize.query(
      `INSERT INTO immo_announcements (tenant_code,titre,contenu,type) VALUES(:code,:titre,:contenu,:type)`,
      { replacements: { code: req.params.tenantCode, titre, contenu, type: type || 'general' } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/announcements/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM immo_announcements WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ── Modifier une fiche ──
ajouterRoutesModifier(router, [authenticate, verifyTenant], {
  'properties': { table: 'immo_properties', colonnes: ['nom', 'type_bien', 'adresse', 'ville', 'surface', 'nb_pieces', 'loyer_mensuel', 'charges', 'description'], obligatoires: ['nom'] },
  'tenants': { table: 'immo_tenants', colonnes: ['nom', 'prenom', 'telephone', 'email', 'cni', 'date_entree', 'loyer', 'caution'], obligatoires: ['nom'] },
  'maintenance': { table: 'immo_maintenance', colonnes: ['titre', 'description', 'type_intervention', 'priorite', 'cout_estime'], obligatoires: ['titre'] },
  'announcements': { table: 'immo_announcements', colonnes: ['titre', 'contenu', 'type'], obligatoires: ['titre', 'contenu'] },
});

// ── Supprimer une fiche ──
ajouterRoutesSupprimer(router, [authenticate, verifyTenant], {
  'payments': { table: 'immo_payments' },
  'maintenance': { table: 'immo_maintenance' },
});

// ── Rapport du mois (recettes, dépenses, bénéfice) ──
ajouterRouteRapport(router, [authenticate, verifyTenant], {
  recettes: [{ label: 'Loyers encaissés', table: LOYERS_ENCAISSES, montant: 'montant', date: 'date_encaisse' }],
  depenses: [{ label: 'Entretien et réparations', table: 'immo_maintenance', montant: 'cout_estime', date: 'created_at', where: "statut <> 'annule'" }],
});

// ── Accès des employés (géré par le propriétaire uniquement) ──
ajouterRoutesAccesEmployes(router, [authenticate, verifyTenantProprietaire]);

export default router;
