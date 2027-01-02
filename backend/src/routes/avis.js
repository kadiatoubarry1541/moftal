// Avis vérifiés : seul un vrai client peut noter un établissement, après un
// rendez-vous accepté dont la date est arrivée, une commande livrée, un achat payé
// en ligne et confirmé par le client, une visite notée par sa clinique, ou pour un
// élève inscrit (lui-même ou son parent).
// Un seul avis par rendez-vous ou commande. Publié tout de suite ; le pro ne peut pas
// le retirer (l'avis resterait sinon choisi par lui), l'admin le peut : l'avis disparaît
// partout et de la note, mais la ligne reste, pour que son auteur ne puisse pas le republier.
import express from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { estLienMessagerie, trouverContact } from '../utils/filtreContacts.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import { vendeurDeLaCommande } from '../services/versGestion.js';
import { elevesLiesEcole } from './school-management.js';
import { preparerPaiementsPro } from '../utils/paiementsPro.js';
import Notification from '../models/Notification.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';

const router = express.Router();
const SELECT = sequelize.QueryTypes.SELECT;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const preparer = () => uneSeuleFois('avis_verifies', () => sequelize.query(`
  CREATE TABLE IF NOT EXISTS avis_verifies (
    id              SERIAL PRIMARY KEY,
    pro_account_id  UUID NOT NULL,
    numero_h        VARCHAR(100) NOT NULL,
    auteur          VARCHAR(120),
    source          VARCHAR(20) NOT NULL,
    source_id       VARCHAR(64) NOT NULL,
    note            INTEGER NOT NULL CHECK (note BETWEEN 1 AND 5),
    commentaire     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE avis_verifies ADD COLUMN IF NOT EXISTS retire_le TIMESTAMPTZ;
  ALTER TABLE avis_verifies ADD COLUMN IF NOT EXISTS retire_par VARCHAR(100);
  CREATE UNIQUE INDEX IF NOT EXISTS avis_verifies_source ON avis_verifies (source, source_id);
  CREATE INDEX IF NOT EXISTS avis_verifies_pro ON avis_verifies (pro_account_id, created_at DESC);
`));

const echec = (res, e) => { console.error('Avis :', e); res.status(500).json({ success: false, message: 'Erreur serveur' }); };

async function avisDe(proId) {
  await preparer();
  const rep = { replacements: { id: proId }, type: SELECT };
  const avis = await sequelize.query(
    `SELECT id, auteur, source, note, commentaire, created_at FROM avis_verifies WHERE pro_account_id = :id AND retire_le IS NULL ORDER BY created_at DESC LIMIT 30`, rep);
  const [s] = await sequelize.query(
    `SELECT COUNT(*)::int AS total, COALESCE(ROUND(AVG(note), 1), 0)::float AS moyenne FROM avis_verifies WHERE pro_account_id = :id AND retire_le IS NULL`, rep);
  return { success: true, avis, total: s.total, moyenne: s.moyenne };
}

router.get('/pro/:id', async (req, res) => {
  try {
    if (!UUID.test(req.params.id)) return res.status(404).json({ success: false, message: 'Établissement introuvable.' });
    res.json(await avisDe(req.params.id));
  } catch (e) { echec(res, e); }
});

router.get('/site/:tenantCode', async (req, res) => {
  try {
    const compte = await ProfessionalAccount.findOne({ where: { tenant_code: req.params.tenantCode, status: 'approved' }, attributes: ['id'] });
    res.json(compte ? await avisDe(compte.id) : { success: true, avis: [], total: 0, moyenne: 0 });
  } catch (e) { echec(res, e); }
});

// Administration : tous les avis publiés, du plus récent au plus ancien (30 à la fois)
router.get('/admin', authenticate, async (req, res) => {
  try {
    if (!estCompteAdmin(req.user)) return res.status(403).json({ success: false, message: "Accès réservé à l'administrateur." });
    await preparer();
    const avant = /^\d{1,9}$/.test(req.query.avant || '') ? +req.query.avant : null;
    const q = String(req.query.q || '').trim().slice(0, 100);
    const avis = await sequelize.query(
      `SELECT v.id, v.auteur, v.source, v.note, v.commentaire, v.created_at, p.name AS etablissement
         FROM avis_verifies v LEFT JOIN professional_accounts p ON p.id = v.pro_account_id
        WHERE v.retire_le IS NULL ${avant ? 'AND v.id < :avant' : ''}
          ${q ? "AND POSITION(LOWER(:q) IN LOWER(CONCAT_WS(' ', p.name, v.auteur, v.commentaire))) > 0" : ''}
        ORDER BY v.id DESC LIMIT 31`, { replacements: { avant, q }, type: SELECT });
    res.json({ success: true, avis: avis.slice(0, 30), suite: avis.length > 30 });
  } catch (e) { echec(res, e); }
});

// Ce que j'ai déjà noté : « rendez_vous:… » / « commande:… »
router.get('/mes', authenticate, async (req, res) => {
  try {
    await preparer();
    const lignes = await sequelize.query('SELECT source, source_id, note FROM avis_verifies WHERE numero_h = :nh', { replacements: { nh: req.userId }, type: SELECT });
    res.json({ success: true, avis: Object.fromEntries(lignes.map((l) => [`${l.source}:${l.source_id}`, l.note])) });
  } catch (e) { echec(res, e); }
});

const compteDuCode = async (code) => {
  const c = await ProfessionalAccount.findOne({ where: { tenant_code: code, status: 'approved' }, attributes: ['id'] });
  return c ? { pro: c.id } : { refus: [404, 'Établissement introuvable.'] };
};

/** L'établissement à noter, ou { refus }. */
async function etablissementANoter(source, sourceId, moi) {
  if (source === 'rendez_vous' && UUID.test(sourceId)) {
    const [r] = await sequelize.query(
      `SELECT professional_account_id AS pro, status, (COALESCE(appointment_date, responded_at::date) <= CURRENT_DATE) AS passe
         FROM appointments WHERE id = :id AND patient_numero_h = :moi LIMIT 1`, { replacements: { id: sourceId, moi }, type: SELECT });
    if (!r) return { refus: [404, 'Rendez-vous introuvable.'] };
    if (r.status !== 'accepted' || !r.passe) return { refus: [409, 'Vous pourrez donner votre avis après le rendez-vous.'] };
    return { pro: r.pro };
  }
  if (source === 'commande' && /^\d{1,9}$/.test(sourceId)) {
    const [c] = await sequelize.query('SELECT * FROM exchange_orders WHERE id = :id AND buyer_numero_h = :moi LIMIT 1', { replacements: { id: +sourceId, moi }, type: SELECT });
    if (!c) return { refus: [404, 'Commande introuvable.'] };
    if (c.statut !== 'livree') return { refus: [409, 'Vous pourrez donner votre avis quand la commande sera livrée.'] };
    const compte = (await vendeurDeLaCommande(c)).compte
      || await ProfessionalAccount.findOne({ where: { ownerNumeroH: c.seller_numero_h, type: 'moftal_vendor', status: 'approved', ...(c.category ? { subSector: c.category } : {}) } });
    return compte ? { pro: compte.id } : { refus: [409, "Ce vendeur n'a pas de page où publier un avis."] };
  }
  if (source === 'achat' && UUID.test(sourceId)) {
    await preparerPaiementsPro();
    const [a] = await sequelize.query("SELECT pro_account_id AS pro, statut FROM paiements_pro WHERE id = :id AND payeur = :moi AND genre = 'commande' LIMIT 1", { replacements: { id: sourceId, moi }, type: SELECT });
    if (!a) return { refus: [404, 'Commande introuvable.'] };
    if (a.statut !== 'validee') return { refus: [409, 'Vous pourrez donner votre avis quand la commande sera livrée.'] };
    return { pro: a.pro };
  }
  if (source === 'patient' && /^\d{1,9}$/.test(sourceId)) {
    const [p] = await sequelize.query('SELECT id, tenant_code FROM clinic_patients WHERE id = :id AND LOWER(TRIM(numero_h)) = LOWER(:moi) LIMIT 1', { replacements: { id: +sourceId, moi }, type: SELECT });
    if (!p) return { refus: [404, 'Dossier patient introuvable.'] };
    const [visite] = await sequelize.query(
      `SELECT 1 AS ok WHERE EXISTS (SELECT 1 FROM clinic_appointments_mgmt WHERE patient_id = :id AND date_rdv <= CURRENT_DATE AND COALESCE(statut, '') <> 'cancelled')
          OR EXISTS (SELECT 1 FROM clinic_medical_records WHERE patient_id = :id) OR EXISTS (SELECT 1 FROM clinic_prescriptions WHERE patient_id = :id)`,
      { replacements: { id: p.id }, type: SELECT });
    return visite ? compteDuCode(p.tenant_code) : { refus: [409, 'Vous pourrez donner votre avis après votre première visite.'] };
  }
  if (source === 'eleve' && /^\d{1,9}$/.test(sourceId)) {
    const [e] = await sequelize.query('SELECT tenant_code FROM school_students WHERE id = :id LIMIT 1', { replacements: { id: +sourceId }, type: SELECT });
    if (!e || !(await elevesLiesEcole(e.tenant_code, moi)).some((x) => x.id === +sourceId)) return { refus: [404, 'Élève introuvable.'] };
    return compteDuCode(e.tenant_code);
  }
  return { refus: [400, 'Avis invalide.'] };
}

const limite = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyGenerator: cleLimite, validate: validationLimite, message: { success: false, message: 'Trop de demandes, réessayez plus tard.' } });

router.post('/', authenticate, limite, async (req, res) => {
  try {
    await preparer();
    const source = String(req.body?.source || '');
    const sourceId = String(req.body?.sourceId || '');
    const note = Number(req.body?.note);
    const commentaire = String(req.body?.commentaire || '').trim().slice(0, 1000);
    if (!Number.isInteger(note) || note < 1 || note > 5) return res.status(400).json({ success: false, message: 'Choisissez de 1 à 5 étoiles.' });
    if (estLienMessagerie(commentaire) || trouverContact(commentaire)) {
      return res.status(400).json({ success: false, message: "N'écrivez pas de numéro ni d'e-mail dans votre avis : il est public." });
    }
    const { pro, refus } = await etablissementANoter(source, sourceId, req.userId);
    if (refus) return res.status(refus[0]).json({ success: false, message: refus[1] });
    const compte = await ProfessionalAccount.findByPk(pro);
    if (!compte) return res.status(404).json({ success: false, message: 'Établissement introuvable.' });
    if (compte.ownerNumeroH === req.userId) return res.status(403).json({ success: false, message: 'Vous ne pouvez pas noter votre propre établissement.' });
    // Public : prénom et initiale seulement
    const auteur = [req.user.prenom, req.user.nomFamille && `${String(req.user.nomFamille)[0]}.`].filter(Boolean).join(' ').slice(0, 120) || 'Client';
    const [cree] = await sequelize.query(
      `INSERT INTO avis_verifies (pro_account_id, numero_h, auteur, source, source_id, note, commentaire)
       VALUES (:pro, :nh, :auteur, :source, :sid, :note, :com) ON CONFLICT (source, source_id) DO NOTHING RETURNING id`,
      { replacements: { pro, nh: req.userId, auteur, source, sid: /^\d+$/.test(sourceId) ? String(+sourceId) : sourceId.toLowerCase(), note, com: commentaire || null }, type: SELECT });
    if (!cree) return res.status(409).json({ success: false, message: 'Vous avez déjà donné votre avis.' });
    await Notification.createNotification({
      recipientNumeroH: compte.ownerNumeroH, type: 'avis_client', title: '⭐ Nouvel avis client',
      message: `${auteur} a donné ${note}/5 à ${compte.name}.`, relatedId: compte.id,
    }).catch((e) => console.error('Avis, notification :', e.message));
    res.status(201).json({ success: true, message: 'Merci ! Votre avis est publié.' });
  } catch (e) { echec(res, e); }
});

router.delete('/:id', authenticate, async (req, res) => {
  try {
    await preparer();
    if (!/^\d{1,9}$/.test(req.params.id)) return res.status(404).json({ success: false, message: 'Avis introuvable.' });
    const [retire] = await sequelize.query(
      estCompteAdmin(req.user)
        ? 'UPDATE avis_verifies SET retire_le = NOW(), retire_par = :moi WHERE id = :id AND retire_le IS NULL RETURNING id'
        : 'DELETE FROM avis_verifies WHERE id = :id AND numero_h = :moi AND retire_le IS NULL RETURNING id',
      { replacements: { id: +req.params.id, moi: req.userId }, type: SELECT });
    if (!retire) return res.status(404).json({ success: false, message: 'Avis introuvable.' });
    res.json({ success: true });
  } catch (e) { echec(res, e); }
});

export default router;
