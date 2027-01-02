import express from 'express';
import multer from 'multer';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { abonnementAJour, enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { priveDepuisFichier } from '../services/mediasPrives.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { avecAccesEmployes } from '../utils/accesEmployes.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import {
  MONTANT_MIN, MONTANT_MAX, preparerPaiementsPro, compteQuiRecoit, chiffrerCommande, estDejaClient, numeroCommande,
  commandePrete, commandeRecuperee, commandeLivree, remettreAvecCode, commandeARembourser, commandeRemboursee,
  compteDuProduit, codeDuCompte, partDuPro, validerParClient, debloquerParAdmin, signalerProbleme,
} from '../utils/paiementsPro.js';
import { resteAvantPlafond, MESSAGE_PLAFOND, fraisLivraison, LIVRAISON_PRIX, LIVRAISON_OFFERTE_DES, LIVRAISON_MIN_MAX, lireMinimumLivraison, ecrireMinimumLivraison } from '../utils/reglesMoftalPay.js';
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
      `SELECT p.id, p.genre, p.montant, p.articles, p.motif, p.adresse, p.mode_service, p.statut, p.raison, p.probleme, p.frais_livraison, p.paye_le, p.livre_le, p.tx_ref, a.name AS etablissement,
              CASE WHEN p.mode_service = 'emporter' AND p.statut IN ('paye', 'prete') THEN p.code END AS code
         FROM paiements_pro p LEFT JOIN professional_accounts a ON a.id = p.pro_account_id
        WHERE p.payeur = :moi AND p.statut <> 'a_payer' ORDER BY p.paye_le DESC LIMIT 100`,
      { replacements: { moi: req.user.numeroH }, type: SELECT });
    res.json({ success: true, achats: achats.map((p) => ({ ...p, numero: numeroCommande(p), montant: Number(p.montant), frais_livraison: Number(p.frais_livraison) })) });
  } catch (e) { erreur(res, e); }
});
// Vidéo de 3 secondes au plus (coupée par l'application) : reçue et satisfait.
// Rangée avec les médias privés : seuls le client et l'administration la voient.
const TYPES_VIDEO = /^video\/(webm|mp4|quicktime|3gpp)$/;
const recevoirVideo = (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } })
  .single('video')(req, res, (e) => (e ? res.status(400).json({ success: false, message: e.code === 'LIMIT_FILE_SIZE' ? 'Vidéo trop lourde : 3 secondes suffisent.' : 'La vidéo n\'a pas pu être lue.' }) : next()));
// Vrai fichier vidéo : WebM (EBML) ou MP4/MOV/3GP (« ftyp »)
const estVideo = (f) => !!f && TYPES_VIDEO.test(f.mimetype) && f.size > 1000
  && (f.buffer.readUInt32BE(0) === 0x1A45DFA3 || f.buffer.toString('latin1', 4, 8) === 'ftyp');

const monAchat = async (req, res, next) => {
  try {
    const [p] = await sequelize.query("SELECT id, statut FROM paiements_pro WHERE id = :id AND payeur = :moi AND genre = 'commande'", { replacements: { id: req.params.id, moi: req.user.numeroH }, type: SELECT });
    if (!p) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
    if (!['paye', 'prete', 'recuperee', 'livree'].includes(p.statut)) return fait(res, false, 'Cette commande est déjà terminée.');
    next();
  } catch (e) { erreur(res, e); }
};
router.post('/moi/achats/:id/valider', authenticate, monAchat, recevoirVideo, async (req, res) => {
  try {
    if (!estVideo(req.file)) return res.status(400).json({ success: false, message: 'Faites une courte vidéo pour confirmer votre commande.' });
    const video = await priveDepuisFichier(req.file, { proprietaire: req.user.numeroH, usage: 'validation-commande' });
    fait(res, await validerParClient(req.params.id, video));
  } catch (e) { erreur(res, e); }
});
router.post('/moi/achats/:id/probleme', authenticate, monAchat, async (req, res) => {
  try {
    const probleme = texte(req.body?.texte, 500);
    if (!probleme) return res.status(400).json({ success: false, message: 'Écrivez ce qui ne va pas.' });
    fait(res, await signalerProbleme(req.params.id, probleme));
  } catch (e) { erreur(res, e); }
});

// ── Admin : toutes les commandes passent par Moftal ──
const admin = [authenticate, (req, res, next) => (estCompteAdmin(req.user) ? next() : res.status(403).json({ success: false, message: 'Accès réservé à l\'administrateur.' }))];
router.get('/admin/commandes', admin, async (_req, res) => {
  try {
    await preparerPaiementsPro();
    const commandes = await sequelize.query(
      `SELECT p.id, p.genre, p.nom, p.telephone, p.montant, p.frais_livraison, p.video, p.probleme, p.debloque_par, p.verse_le, p.articles, p.motif, p.adresse, p.mode_service, p.statut, p.raison, p.paye_le, p.livre_le, p.tx_ref, p.payeur,
              a.name AS etablissement, a.phone AS pro_telephone, a.address AS pro_adresse, a.city AS pro_ville
         FROM paiements_pro p LEFT JOIN professional_accounts a ON a.id = p.pro_account_id
        WHERE p.statut <> 'a_payer'
        ORDER BY (p.genre = 'service' OR p.statut IN ('validee', 'rembourse')), p.paye_le DESC LIMIT 1000`, { type: SELECT });
    res.json({ success: true, commandes: commandes.map((p) => ({ ...p, numero: numeroCommande(p), montant: Number(p.montant), frais_livraison: Number(p.frais_livraison) })) });
  } catch (e) { erreur(res, e); }
});
// Montant minimum pour la livraison offerte ; 0 = seulement le nombre de produits
router.post('/admin/livraison', admin, async (req, res) => {
  try {
    const minimum = Number(String(req.body?.minimum ?? '').replace(/\s/g, '') || NaN);
    if (!Number.isInteger(minimum) || minimum < 0 || minimum > LIVRAISON_MIN_MAX) {
      return res.status(400).json({ success: false, message: `Écrivez un montant entre 0 et ${LIVRAISON_MIN_MAX.toLocaleString('fr-FR')} GNF.` });
    }
    await ecrireMinimumLivraison(minimum, req.user.numeroH);
    res.json({ success: true, livraison: await regleLivraison() });
  } catch (e) { erreur(res, e); }
});
router.post('/admin/commandes/:id/:action', admin, async (req, res) => {
  try {
    const { id, action } = req.params;
    if (action === 'recuperee') return fait(res, await commandeRecuperee(id));
    if (action === 'livree') return fait(res, await commandeLivree(id));
    if (action === 'debloquer') {
      const raison = texte(req.body?.raison, 300);
      if (!raison) return res.status(400).json({ success: false, message: 'Écrivez pourquoi vous payez sans la vidéo du client.' });
      return fait(res, await debloquerParAdmin(id, req.user.numeroH, raison));
    }
    if (action === 'remboursee') return fait(res, await commandeRemboursee(id));
    if (action === 'annuler') {
      const raison = texte(req.body?.raison, 300);
      if (!raison) return res.status(400).json({ success: false, message: 'Écrivez la raison : le client la verra.' });
      return fait(res, await commandeARembourser(id, raison, true));
    }
    res.status(404).json({ success: false, message: 'Action inconnue.' });
  } catch (e) { erreur(res, e); }
});

// Règle de livraison, affichée avant de payer (calculée ici, jamais par l'écran)
const regleLivraison = async () => ({ prix: LIVRAISON_PRIX, offerteDes: LIVRAISON_OFFERTE_DES, minimum: await lireMinimumLivraison() });
router.get('/regles/livraison', async (_req, res) => {
  try { res.json({ success: true, livraison: await regleLivraison() }); } catch (e) { erreur(res, e); }
});
const lireProduit = async (id) => (UUID.test(id) ? (await sequelize.query(
  'SELECT id, title, price, currency, category, numero_h, to_jsonb(e)->>\'source_gestion\' AS source_gestion FROM exchange_products e WHERE id = :id AND is_active = true', { replacements: { id }, type: SELECT }))[0] : null);

// ── Publication de l'Échange (avant /:tenantCode) ──
router.get('/echange/:produit/options', async (req, res) => {
  try {
    const compte = paiementEnLigne() ? await compteDuProduit(await lireProduit(req.params.produit)) : null;
    res.json({ success: true, genre: compte ? 'commande' : null, livraison: await regleLivraison() });
  } catch (e) { erreur(res, e); }
});
router.post('/echange/:produit', authenticate, async (req, res) => {
  try {
    const produit = await lireProduit(req.params.produit);
    const compte = await compteDuProduit(produit);
    if (!compte) return res.status(404).json({ success: false, message: 'Ce produit ne peut pas être payé en ligne pour le moment.' });
    await preparerPaiement(req, res, compte, 'commande', [{ id: `echange-${produit.id}`, quantite: req.body?.quantite }]);
  } catch (e) { erreur(res, e); }
});

// GET /:tenantCode/options — quel bouton montrer sur le site
router.get('/:tenantCode/options', async (req, res) => {
  try {
    const r = paiementEnLigne() ? await compteQuiRecoit(req.params.tenantCode) : null;
    res.json({ success: true, genre: r?.genre || null, livraison: await regleLivraison() });
  } catch (e) { erreur(res, e); }
});

// POST /:tenantCode — prépare le paiement d'une commande ({ articles }) ou d'un service ({ montant, motif })
router.post('/:tenantCode', authenticate, async (req, res) => {
  try {
    const r = await compteQuiRecoit(req.params.tenantCode);
    if (!r) return res.status(404).json({ success: false, message: 'Cet établissement ne reçoit pas de paiement pour le moment.' });
    await preparerPaiement(req, res, r.compte, r.genre, req.body?.articles);
  } catch (e) { erreur(res, e); }
});

async function preparerPaiement(req, res, compte, genre, demandes) {
  const non = (statut, message, code) => res.status(statut).json({ success: false, message, ...(code && { code }) });
  if (!paiementEnLigne()) return non(503, 'Le paiement en ligne n\'est pas encore ouvert.');
  const moi = req.user.numeroH;
  if (moi === compte.ownerNumeroH) return non(400, 'Vous ne pouvez pas vous payer vous-même.');
  const nom = texte(req.body?.nom, 255) || [req.user.prenom, req.user.nomFamille].filter(Boolean).join(' ') || moi;
  const telephone = texte(req.body?.telephone, 50);
  if (telephone.replace(/\D/g, '').length < 8) return non(400, 'Votre numéro de téléphone est obligatoire.');
  const fiche = { nom, telephone, articles: [], motif: texte(req.body?.motif, 500) || null, adresse: null, mode: null, frais: 0 };
  let montant;
  if (genre === 'commande') {
    const c = await chiffrerCommande(compte, demandes);
    if (c.erreur) return non(409, c.erreur);
    fiche.articles = c.articles;
    fiche.mode = req.body?.mode === 'livraison' ? 'livraison' : 'emporter';
    fiche.adresse = texte(req.body?.adresse, 500) || null;
    if (fiche.mode === 'livraison' && !fiche.adresse) return non(400, 'L\'adresse de livraison est obligatoire.');
    fiche.frais = fraisLivraison(fiche.mode, c.articles, c.total, await lireMinimumLivraison());
    montant = c.total + fiche.frais;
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
  await preparerPaiementsPro();
  if (montant - fiche.frais > await resteAvantPlafond(compte.id)) return non(409, MESSAGE_PLAFOND);
  if (compte.type === 'restaurant') await preparerColonnesCommandeSite();
  const [p] = await sequelize.query(
    `INSERT INTO paiements_pro (tenant_code, pro_account_id, payeur, nom, telephone, genre, montant, frais_livraison, articles, motif, adresse, mode_service)
     VALUES (:code, :compte, :moi, :nom, :telephone, :genre, :montant, :frais, CAST(:articles AS JSONB), :motif, :adresse, :mode) RETURNING id, montant`,
    { replacements: { code: codeDuCompte(compte), compte: compte.id, moi, genre, montant, ...fiche, articles: JSON.stringify(fiche.articles) }, type: SELECT });
  return res.status(201).json({ success: true, id: p.id, montant: Number(p.montant), fraisLivraison: fiche.frais });
}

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

// Ce qu'un pro voit : quoi préparer et sa part, jamais les contacts ni la vidéo du client
// (un service est payé par un client qu'il connaît déjà : nom et téléphone visibles).
const COLONNES_PRO = `id, genre, montant, frais_livraison, articles, motif, mode_service, statut, raison, paye_le, livre_le, verse_le, tx_ref,
  CASE WHEN genre = 'service' THEN nom END AS nom, CASE WHEN genre = 'service' THEN telephone END AS telephone`;
const pourLePro = ({ frais_livraison, ...p }) => ({ ...p, numero: numeroCommande(p), montant: partDuPro({ montant: p.montant, frais_livraison }) });

async function actionDuPro(req, res, p) {
  if (!p) return res.status(404).json({ success: false, message: 'Commande introuvable.' });
  const { action } = req.params;
  if (action === 'prete') return fait(res, await commandePrete(p));
  if (action === 'indisponible') return fait(res, await commandeARembourser(p.id, texte(req.body?.raison, 300) || 'article indisponible', false));
  if (action === 'remise') {
    const r = await remettreAvecCode(p, req.body?.code);
    return fait(res, !r.erreur, r.erreur);
  }
  return res.status(404).json({ success: false, message: 'Action inconnue.' });
}

// ── Vendeur de l'Échange (compte sans établissement ; avant /:tenantCode) ──
const mesComptesVendeur = async (req) => {
  await preparerPaiementsPro();
  const comptes = await ProfessionalAccount.findAll({ where: { ownerNumeroH: req.user.numeroH, type: 'moftal_vendor', status: 'approved' } });
  const ouverts = [];
  for (const c of comptes) if (await abonnementAJour(c)) ouverts.push(c.id);
  return { tous: comptes.map((c) => c.id), ouverts };
};
router.get('/vendeur/recus', authenticate, async (req, res) => {
  try {
    const { tous, ouverts } = await mesComptesVendeur(req);
    const lire = (ids) => (ids.length ? sequelize.query(
      `SELECT ${COLONNES_PRO} FROM paiements_pro WHERE pro_account_id IN (:ids) AND statut <> 'a_payer' ORDER BY paye_le DESC LIMIT 200`, { replacements: { ids }, type: SELECT }) : []);
    const fermes = (await lire(tous.filter((id) => !ouverts.includes(id)))).filter((p) => ['paye', 'prete'].includes(p.statut)).length;
    res.json({ success: true, paiements: (await lire(ouverts)).map(pourLePro), verrouillees: fermes });
  } catch (e) { erreur(res, e); }
});
router.post('/vendeur/recus/:id/:action', authenticate, async (req, res) => {
  try {
    const { ouverts } = await mesComptesVendeur(req);
    const [p] = ouverts.length ? await sequelize.query(
      "SELECT id FROM paiements_pro WHERE id = :id AND pro_account_id IN (:ids) AND genre = 'commande' AND statut <> 'a_payer'", { replacements: { id: req.params.id, ids: ouverts }, type: SELECT }) : [];
    await actionDuPro(req, res, p);
  } catch (e) { erreur(res, e); }
});

// GET /:tenantCode/recus — commandes et paiements reçus (gestion)
router.get('/:tenantCode/recus', authenticate, verifierGestion, async (req, res) => {
  try {
    await preparerPaiementsPro();
    const paiements = await sequelize.query(
      `SELECT ${COLONNES_PRO} FROM paiements_pro WHERE tenant_code = :code AND statut <> 'a_payer' ORDER BY paye_le DESC LIMIT 200`,
      { replacements: { code: req.params.tenantCode }, type: SELECT });
    res.json({ success: true, paiements: paiements.map(pourLePro) });
  } catch (e) { erreur(res, e); }
});

// POST /:tenantCode/recus/:id/(prete|remise|indisponible) — ce que le pro peut faire
router.post('/:tenantCode/recus/:id/:action', authenticate, verifierGestion, async (req, res) => {
  try {
    const [p] = await sequelize.query("SELECT id FROM paiements_pro WHERE id = :id AND tenant_code = :code AND genre = 'commande' AND statut <> 'a_payer'",
      { replacements: { id: req.params.id, code: req.params.tenantCode }, type: SELECT });
    await actionDuPro(req, res, p);
  } catch (e) { erreur(res, e); }
});

export default router;
