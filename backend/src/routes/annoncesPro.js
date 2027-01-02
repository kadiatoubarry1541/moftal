import express from 'express';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import { notifierUtilisateur } from '../utils/notificationsEtablissement.js';
import { prevenirAdmins } from '../utils/prevenirAdmins.js';

// Annonces officielles de Moftal à tous les professionnels. Chacun peut répondre :
// sa réponse est privée, seule l'administration la voit (jamais les autres pros).
const router = express.Router();
const SELECT = sequelize.QueryTypes.SELECT;
const texte = (v, max) => String(v ?? '').trim().slice(0, max);
const erreur = (res, e) => { console.error('annonces-pro:', e.message); res.status(500).json({ success: false, message: 'Erreur serveur' }); };
const non = (res, statut, message) => res.status(statut).json({ success: false, message });

let tables = null;
const preparer = () => (tables ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS "annonces_pro" (
    "id" SERIAL PRIMARY KEY, "titre" VARCHAR(150) NOT NULL, "message" TEXT NOT NULL,
    "auteur" VARCHAR(100) NOT NULL, "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS "annonces_pro_reponses" (
    "id" SERIAL PRIMARY KEY, "annonce_id" INTEGER NOT NULL REFERENCES "annonces_pro"("id") ON DELETE CASCADE,
    "pro" VARCHAR(100) NOT NULL, "de_moftal" BOOLEAN NOT NULL DEFAULT false,
    "texte" TEXT NOT NULL, "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS "idx_annonces_pro_rep" ON "annonces_pro_reponses" ("annonce_id", "pro");
`).catch((e) => { tables = null; throw e; }));

const estPro = async (nh) => (await sequelize.query(
  "SELECT 1 FROM professional_accounts WHERE owner_numero_h = :nh AND status = 'approved' LIMIT 1", { replacements: { nh }, type: SELECT })).length > 0;

router.use(authenticate, async (req, res, next) => {
  try {
    await preparer();
    req.moftal = estCompteAdmin(req.user);
    if (!req.moftal && !(await estPro(req.user.numeroH))) return non(res, 403, 'Réservé aux professionnels inscrits sur Moftal.');
    next();
  } catch (e) { erreur(res, e); }
});

// GET / — les annonces ; un pro voit ses propres réponses, l'administration les voit toutes
router.get('/', async (req, res) => {
  try {
    const annonces = await sequelize.query('SELECT id, titre, message, created_at FROM annonces_pro ORDER BY id DESC LIMIT 50', { type: SELECT });
    const reponses = annonces.length ? await sequelize.query(
      `SELECT r.id, r.annonce_id, r.pro, r.de_moftal, r.texte, r.created_at,
              (SELECT string_agg(a.name, ', ') FROM professional_accounts a WHERE a.owner_numero_h = r.pro AND a.status = 'approved') AS nom
         FROM annonces_pro_reponses r WHERE r.annonce_id IN (:ids) ${req.moftal ? '' : 'AND r.pro = :moi'} ORDER BY r.id`,
      { replacements: { ids: annonces.map((a) => a.id), moi: req.user.numeroH }, type: SELECT }) : [];
    res.json({ success: true, moftal: req.moftal, annonces: annonces.map((a) => ({ ...a, reponses: reponses.filter((r) => r.annonce_id === a.id) })) });
  } catch (e) { erreur(res, e); }
});

// POST / — l'administration publie : chaque pro approuvé reçoit une notification
router.post('/', async (req, res) => {
  try {
    if (!req.moftal) return non(res, 403, 'Accès réservé à l\'administrateur.');
    const titre = texte(req.body?.titre, 150), message = texte(req.body?.message, 5000);
    if (!titre || !message) return non(res, 400, 'Écrivez un titre et un message.');
    await sequelize.query('INSERT INTO annonces_pro (titre, message, auteur) VALUES (:titre, :message, :moi)', { replacements: { titre, message, moi: req.user.numeroH } });
    const pros = await sequelize.query("SELECT DISTINCT owner_numero_h AS nh FROM professional_accounts WHERE status = 'approved' AND owner_numero_h IS NOT NULL", { type: SELECT });
    res.status(201).json({ success: true, destinataires: pros.length });
    for (const { nh } of pros) await notifierUtilisateur(nh, 'pro_announcement', `${titre} — ${message.slice(0, 200)}`, { titre: '📢 Annonce de Moftal', url: '/annonces-moftal' });
  } catch (e) { if (res.headersSent) console.error('annonces-pro:', e.message); else erreur(res, e); }
});

// POST /:id/reponses — réponse privée d'un pro, ou de l'administration à un pro ({ pro })
router.post('/:id/reponses', async (req, res) => {
  try {
    const id = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0;
    const contenu = texte(req.body?.texte, 2000);
    if (!contenu) return non(res, 400, 'Écrivez votre réponse.');
    const [annonce] = await sequelize.query('SELECT titre FROM annonces_pro WHERE id = :id', { replacements: { id }, type: SELECT });
    if (!annonce) return non(res, 404, 'Annonce introuvable.');
    const pro = req.moftal ? texte(req.body?.pro, 100) : req.user.numeroH;
    if (req.moftal && !(await estPro(pro))) return non(res, 400, 'Professionnel introuvable.');
    await sequelize.query('INSERT INTO annonces_pro_reponses (annonce_id, pro, de_moftal, texte) VALUES (:id, :pro, :moftal, :contenu)',
      { replacements: { id, pro, moftal: req.moftal, contenu } });
    if (req.moftal) await notifierUtilisateur(pro, 'pro_announcement', contenu.slice(0, 200), { titre: '📢 Réponse de Moftal', url: '/annonces-moftal' });
    else await prevenirAdmins(`Réponse d'un professionnel à « ${annonce.titre} » : ${contenu.slice(0, 200)}`, '📢 Réponse à une annonce');
    res.status(201).json({ success: true });
  } catch (e) { erreur(res, e); }
});

export default router;
