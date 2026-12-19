import express from 'express';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';

/**
 * Applications installées : une même application (Moftal, ou l'app d'une gestion
 * interne) ne doit être installée qu'une fois sur un appareil.
 *
 * L'application installée, à chaque ouverture, se signale ici. Le site ouvert
 * dans le navigateur du même appareil le demande ensuite au serveur et dit
 * « déjà installée » au lieu de proposer une deuxième installation. C'est
 * indispensable car l'app d'une gestion (gestions.moftal.com) et le site
 * (moftal.com), ou l'app et Safari sur iPhone, ne partagent pas la mémoire du
 * téléphone : seule la base sait que l'app est là.
 *
 *   POST /api/installations/lancement { app, appareil, plateforme } → l'app installée vient de s'ouvrir
 *   GET  /api/installations?app=&appareil=                          → { installee, autresAppareils }
 *   POST /api/installations/retiree   { app, appareil }             → la personne l'a supprimée de cet appareil
 *
 * « appareil » = empreinte de l'appareil (écran, système, langue…), la même dans
 * l'app installée et dans le navigateur du même téléphone.
 */
const router = express.Router();
router.use(authenticate);

const Q = sequelize.QueryTypes;
// Sans ouverture depuis 60 jours, l'app est considérée supprimée.
const VALIDITE_JOURS = 60;

let tablePrete = null;
const preparerTable = () => (tablePrete ||= (async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS applications_installees (
      numero_h    VARCHAR(100) NOT NULL,
      app         VARCHAR(160) NOT NULL,
      appareil    VARCHAR(200) NOT NULL,
      plateforme  VARCHAR(20),
      installee_le        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      derniere_ouverture  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ouvertures  INTEGER NOT NULL DEFAULT 1,
      retiree_le  TIMESTAMPTZ,
      PRIMARY KEY (numero_h, app, appareil)
    )`);
  await sequelize.query('CREATE INDEX IF NOT EXISTS applications_installees_app ON applications_installees (app)');
})().catch((e) => { tablePrete = null; throw e; }));

// Clés d'application acceptées : moftal, info, ia, gestion:<code>, pro:<id>
const APP_VALIDE = /^(moftal|info|ia|gestion:[A-Za-z0-9_.~%-]{1,120}|pro:[A-Za-z0-9_-]{1,120})$/;
const lireApp = (v) => (typeof v === 'string' && APP_VALIDE.test(v) ? v : null);
const lireAppareil = (v) => (typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : null);
const PLATEFORMES = ['android', 'ios', 'ordinateur', 'autre'];

router.post('/lancement', async (req, res) => {
  const app = lireApp(req.body?.app);
  const appareil = lireAppareil(req.body?.appareil);
  if (!app || !appareil) return res.status(400).json({ success: false, message: 'Application ou appareil invalide' });
  const plateforme = PLATEFORMES.includes(req.body?.plateforme) ? req.body.plateforme : 'autre';
  try {
    await preparerTable();
    await sequelize.query(`
      INSERT INTO applications_installees (numero_h, app, appareil, plateforme)
      VALUES (:nh, :app, :appareil, :plateforme)
      ON CONFLICT (numero_h, app, appareil) DO UPDATE
        SET derniere_ouverture = NOW(), retiree_le = NULL, plateforme = EXCLUDED.plateforme,
            ouvertures = applications_installees.ouvertures + 1,
            installee_le = CASE WHEN applications_installees.retiree_le IS NULL
                                THEN applications_installees.installee_le ELSE NOW() END`,
      { replacements: { nh: req.user.numeroH, app, appareil, plateforme } });
    res.json({ success: true });
  } catch (e) {
    console.error('installations/lancement:', e.message);
    res.status(500).json({ success: false, message: "Impossible d'enregistrer l'application" });
  }
});

router.get('/', async (req, res) => {
  const app = lireApp(req.query.app);
  const appareil = lireAppareil(req.query.appareil);
  if (!app || !appareil) return res.status(400).json({ success: false, message: 'Application ou appareil invalide' });
  try {
    await preparerTable();
    const lignes = await sequelize.query(`
      SELECT appareil = :appareil AS ici
        FROM applications_installees
       WHERE numero_h = :nh AND app = :app AND retiree_le IS NULL
         AND derniere_ouverture > NOW() - INTERVAL '${VALIDITE_JOURS} days'`,
      { replacements: { nh: req.user.numeroH, app, appareil }, type: Q.SELECT });
    res.json({
      success: true,
      installee: lignes.some((l) => l.ici),
      autresAppareils: lignes.filter((l) => !l.ici).length,
    });
  } catch (e) {
    console.error('installations/etat:', e.message);
    res.status(500).json({ success: false, message: "Impossible de vérifier l'application" });
  }
});

router.post('/retiree', async (req, res) => {
  const app = lireApp(req.body?.app);
  const appareil = lireAppareil(req.body?.appareil);
  if (!app || !appareil) return res.status(400).json({ success: false, message: 'Application ou appareil invalide' });
  try {
    await preparerTable();
    await sequelize.query(`
      UPDATE applications_installees SET retiree_le = NOW()
       WHERE numero_h = :nh AND app = :app AND appareil = :appareil AND retiree_le IS NULL`,
      { replacements: { nh: req.user.numeroH, app, appareil } });
    res.json({ success: true });
  } catch (e) {
    console.error('installations/retiree:', e.message);
    res.status(500).json({ success: false, message: "Impossible d'enregistrer" });
  }
});

export default router;
