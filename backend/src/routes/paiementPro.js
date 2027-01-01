import express from 'express';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { avecAccesEmployes } from '../utils/accesEmployes.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import {
  MONTANT_MIN, MONTANT_MAX, preparerPaiementsPro, compteQuiRecoit, chiffrerCommande, estDejaClient, numeroCommande,
  commandePrete, commandeRecuperee, commandeLivree, remettreAvecCode, commandeARembourser, commandeRemboursee,
} from '../utils/paiementsPro.js';
import { resteAvantPlafond, MESSAGE_PLAFOND } from '../utils/reglesMoftalPay.js';
import { modePaiementDjomy } from './djomyPayment.js';
import { preparerColonnesCommandeSite } from './pro-public.js';

// Payer un établissement depuis son site (voir utils/paiementsPro.js). Ici on prépare
// le paiement ; il est encaissé par /api/djomy avec purpose = 'paiement_pro'.
const router = express.Router();
const SELECT = sequelize.QueryTypes.SELECT;
const erreur = (res, e) => { console.error('paiement-pro:', e.message); return res.status(500).json({ success: false, message: 'Erreur serveur' }); };
const texte = (v, max) => String(v ?? '').trim().slice(0, max);

// En ligne, seulement avec de vrais encaissements : jamais d'argent fictif sur le compte d'un pro
export const paiementEnLigne = () => modePaiementDjomy() === 'reel' || !(process.env.NODE_ENV === 'production' || process.env.RENDER);

const UUID = /^[0-9a-f-]{36}$/i;
const TROP_TARD = 'Cette commande vient de changer. Rechargez la page.';
const fait = (res, ok, message = TROP_TARD) => (ok ? res.json({ success: true }) : res.status(409).json({ success: false, message }));
router.param('id', async (req, res, next, id) => {
  if (!UUID.test(id)) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
  try { await preparerPaiementsPro(); next(); } catch (e) { erreur(res, e); }
});

// ── Client : ses achats (chemins fixes, avant /:tenantCode) ──
router.get('/moi/achats', authenticate, async (req, res) => {
  try {
    await preparerPaiementsPro();
    const achats = await sequelize.query(
      `SELECT p.id, p.genre, p.montant, p.articles, p.motif, p.adresse, p.mode_service, p.statut, p.raison, p.paye_le, p.livre_le, p.tx_ref, a.name AS etablissement,
              CASE WHEN p.statut IN ('paye', 'prete', 'recuperee') THEN p.code END AS code
         FROM paiements_pro p LEFT JOIN professional_accounts a ON a.id = p.pro_account_id
        WHERE p.payeur = :moi AND p.statut <> 'a_payer' ORDER BY p.paye_le DESC LIMIT 100`,
      { replacements: { moi: req.user.numeroH }, type: SELECT });
    res.json({ success: true, achats: achats.map((p) => ({ ...p, numero: numeroCommande(p), montant: Number(p.montant) })) });
  } catch (e) { erreur(res, e); }
});
// Le client confirme lui-même qu'il a tout reçu
router.post('/moi/achats/:id/recu', authenticate, async (req, res) => {
  try {
    const [p] = await sequelize.query('SELECT id FROM paiements_pro WHERE id = :id AND payeur = :moi', { replacements: { id: req.params.id, moi: req.user.numeroH }, type: SELECT });
    if (!p) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
    fait(res, await commandeLivree(p.id));
  } catch (e) { erreur(res, e); }
});

// ── Admin : toutes les commandes passent par Moftal ──
const admin = [authenticate, (req, res, next) => (estCompteAdmin(req.user) ? next() : res.status(403).json({ success: false, message: 'Accès réservé à l\'administrateur.' }))];
router.get('/admin/commandes', admin, async (_req, res) => {
  try {
    await preparerPaiementsPro();
    const commandes = await sequelize.query(
      `SELECT p.id, p.nom, p.telephone, p.montant, p.articles, p.motif, p.adresse, p.mode_service, p.statut, p.raison, p.paye_le, p.livre_le, p.tx_ref, p.payeur,
              a.name AS etablissement, a.phone AS pro_telephone, a.address AS pro_adresse, a.city AS pro_ville
         FROM paiements_pro p LEFT JOIN professional_accounts a ON a.id = p.pro_account_id
        WHERE p.genre = 'commande' AND p.statut <> 'a_payer'
        ORDER BY (p.statut IN ('livree', 'rembourse')), p.paye_le DESC LIMIT 500`, { type: SELECT });
    res.json({ success: true, commandes: commandes.map((p) => ({ ...p, numero: numeroCommande(p), montant: Number(p.montant) })) });
  } catch (e) { erreur(res, e); }
});
router.post('/admin/commandes/:id/:action', admin, async (req, res) => {
  try {
    const { id, action } = req.params;
    if (action === 'recuperee') return fait(res, await commandeRecuperee(id));
    if (action === 'livree') return fait(res, await commandeLivree(id));
    if (action === 'remboursee') return fait(res, await commandeRemboursee(id));
    if (action === 'annuler') {
      const raison = texte(req.body?.raison, 300);
      if (!raison) return res.status(400).json({ success: false, message: 'Écrivez la raison : le client la verra.' });
      return fait(res, await commandeARembourser(id, raison, true));
    }
    res.status(404).json({ success: false, message: 'Action inconnue.' });
  } catch (e) { erreur(res, e); }
});

// GET /:tenantCode/options — quel bouton montrer sur le site
router.get('/:tenantCode/options', async (req, res) => {
  try {
    const r = paiementEnLigne() ? await compteQuiRecoit(req.params.tenantCode) : null;
    res.json({ success: true, genre: r?.genre || null });
  } catch (e) { erreur(res, e); }
});

// POST /:tenantCode — prépare le paiement d'une commande ({ articles }) ou d'un service ({ montant, motif })
router.post('/:tenantCode', authenticate, async (req, res) => {
  const non = (statut, message, code) => res.status(statut).json({ success: false, message, ...(code && { code }) });
  try {
    if (!paiementEnLigne()) return non(503, 'Le paiement en ligne n\'est pas encore ouvert.');
    const r = await compteQuiRecoit(req.params.tenantCode);
    if (!r) return non(404, 'Cet établissement ne reçoit pas de paiement pour le moment.');
    const { compte, genre } = r;
    const moi = req.user.numeroH;
    if (moi === compte.ownerNumeroH) return non(400, 'C\'est votre propre établissement.');
    const nom = texte(req.body?.nom, 255) || [req.user.prenom, req.user.nomFamille].filter(Boolean).join(' ') || moi;
    const telephone = texte(req.body?.telephone, 50);
    if (telephone.replace(/\D/g, '').length < 8) return non(400, 'Votre numéro de téléphone est obligatoire.');
    const fiche = { nom, telephone, articles: [], motif: texte(req.body?.motif, 500) || null, adresse: null, mode: null };
    let montant;
    if (genre === 'commande') {
      const c = await chiffrerCommande(compte, req.body?.articles);
      if (c.erreur) return non(409, c.erreur);
      montant = c.total;
      fiche.articles = c.articles;
      fiche.mode = req.body?.mode === 'livraison' ? 'livraison' : 'emporter';
      fiche.adresse = texte(req.body?.adresse, 500) || null;
      if (fiche.mode === 'livraison' && !fiche.adresse) return non(400, 'L\'adresse de livraison est obligatoire.');
    } else {
      if (!(await estDejaClient(compte, moi))) {
        return non(403, 'Vous pourrez payer ici après votre premier rendez-vous accepté, ou quand l\'établissement vous aura ajouté à ses clients.', 'PAS_CLIENT');
      }
      montant = Number(req.body?.montant);
      if (!Number.isInteger(montant)) return non(400, 'Montant invalide.');
      if (!fiche.motif) return non(400, 'Écrivez ce que vous payez.');
    }
    if (montant < MONTANT_MIN || montant > MONTANT_MAX) {
      return non(400, `Le montant doit être entre ${MONTANT_MIN.toLocaleString('fr-FR')} et ${MONTANT_MAX.toLocaleString('fr-FR')} GNF.`);
    }
    if (montant > await resteAvantPlafond(compte.id)) return non(409, MESSAGE_PLAFOND);
    await preparerPaiementsPro();
    if (compte.type === 'restaurant') await preparerColonnesCommandeSite();
    const [p] = await sequelize.query(
      `INSERT INTO paiements_pro (tenant_code, pro_account_id, payeur, nom, telephone, genre, montant, articles, motif, adresse, mode_service)
       VALUES (:code, :compte, :moi, :nom, :telephone, :genre, :montant, CAST(:articles AS JSONB), :motif, :adresse, :mode) RETURNING id, montant`,
      { replacements: { code: compte.tenant_code, compte: compte.id, moi, genre, montant, ...fiche, articles: JSON.stringify(fiche.articles) }, type: SELECT });
    res.status(201).json({ success: true, id: p.id, montant: Number(p.montant) });
  } catch (e) { erreur(res, e); }
});

const verifierGestion = avecAccesEmployes(async (req, res, next) => {
  try {
    const [t] = await sequelize.query('SELECT * FROM management_tenants WHERE tenant_code = :code', { replacements: { code: req.params.tenantCode }, type: SELECT });
    const proprietaire = t && String(t.owner_numero_h || '').toLowerCase() === String(req.userId || '').toLowerCase();
    const admin = !req.employe && estCompteAdmin(req.user);
    if (!t || (!proprietaire && !admin)) return res.status(403).json({ success: false, message: 'Accès refusé à cet établissement.' });
    req.tenant = t;
    return admin ? next() : enforceGestionAccess(req, res, next);
  } catch (e) { erreur(res, e); }
});

// GET /:tenantCode/recus — commandes et paiements reçus (gestion).
// Une commande ne montre jamais les contacts du client : tout passe par Moftal.
router.get('/:tenantCode/recus', authenticate, verifierGestion, async (req, res) => {
  try {
    await preparerPaiementsPro();
    const paiements = await sequelize.query(
      `SELECT id, genre, montant, articles, motif, mode_service, statut, raison, paye_le, livre_le, verse_le, tx_ref,
              CASE WHEN genre = 'service' THEN nom END AS nom, CASE WHEN genre = 'service' THEN telephone END AS telephone
         FROM paiements_pro WHERE tenant_code = :code AND statut <> 'a_payer' ORDER BY paye_le DESC LIMIT 200`,
      { replacements: { code: req.params.tenantCode }, type: SELECT });
    res.json({ success: true, paiements: paiements.map((p) => ({ ...p, numero: numeroCommande(p), montant: Number(p.montant) })) });
  } catch (e) { erreur(res, e); }
});

// POST /:tenantCode/recus/:id/(prete|remise|indisponible) — ce que le pro peut faire
router.post('/:tenantCode/recus/:id/:action', authenticate, verifierGestion, async (req, res) => {
  try {
    const [p] = await sequelize.query("SELECT id FROM paiements_pro WHERE id = :id AND tenant_code = :code AND genre = 'commande' AND statut <> 'a_payer'",
      { replacements: { id: req.params.id, code: req.params.tenantCode }, type: SELECT });
    if (!p) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
    if (req.params.action === 'prete') return fait(res, await commandePrete(p));
    if (req.params.action === 'indisponible') return fait(res, await commandeARembourser(p.id, texte(req.body?.raison, 300) || 'article indisponible', false));
    if (req.params.action === 'remise') {
      const r = await remettreAvecCode(p, req.body?.code);
      return fait(res, !r.erreur, r.erreur);
    }
    res.status(404).json({ success: false, message: 'Action inconnue.' });
  } catch (e) { erreur(res, e); }
});

export default router;
