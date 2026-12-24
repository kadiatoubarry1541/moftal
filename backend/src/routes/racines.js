import express from 'express';
import { Op } from 'sequelize';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import User from '../models/User.js';
import { sequelize } from '../config/database.js';

const router = express.Router();

// Même ethnie écrite autrement (« Peul », « Peuls », « peulh », « Malinke ») :
// comparée sans majuscules, accents, espaces autour ni pluriel.
const normaliser = (sql) =>
  `regexp_replace(translate(lower(trim(${sql})), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'), 'h?s?$', '')`;

// GET /api/racines/ma-communaute
// Retourne tous les membres ayant la même ethnie que l'utilisateur connecté
router.get('/ma-communaute', authenticate, async (req, res) => {
  try {
    const ethnie = String(req.user.ethnie || '').trim();

    if (!ethnie) {
      return res.json({ success: true, ethnie: null, members: [], total: 0 });
    }

    const members = await User.findAll({
      where: {
        [Op.and]: sequelize.literal(`${normaliser('"ethnie"')} = ${normaliser(sequelize.escape(ethnie))}`),
        isActive: { [Op.ne]: false }
      },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'pays', 'generation', 'prefecture', 'regionOrigine'],
      order: [['prenom', 'ASC']],
      limit: 500
    });

    res.json({
      success: true,
      ethnie,
      total: members.length,
      members: members.map(m => ({
        numeroH: m.numeroH,
        prenom: m.prenom || '',
        nomFamille: m.nomFamille || '',
        photo: m.photo || null,
        pays: m.pays || '',
        // Pas de colonne « ville » dans les comptes : la préfecture
        ville: m.prefecture || '',
        generation: m.generation || '',
        regionOrigine: m.regionOrigine || ''
      }))
    });
  } catch (err) {
    console.error('[Racines] Erreur ma-communaute:', err);
    res.status(500).json({ success: false, error: 'Erreur serveur' });
  }
});

// GET /api/racines/stats
// Retourne toutes les ethnies avec leur nombre de membres
router.get('/stats', authenticate, async (req, res) => {
  try {
    const [rows] = await sequelize.query(
      `SELECT ethnie, COUNT(*) as total FROM users WHERE ethnie IS NOT NULL AND ethnie != '' GROUP BY ethnie ORDER BY total DESC`
    );
    res.json({ success: true, stats: rows });
  } catch (err) {
    console.error('[Racines] Erreur stats:', err);
    res.status(500).json({ success: false, error: 'Erreur serveur' });
  }
});

// ── L'histoire de la tribu ─────────────────────────────────────────────────
// Écrite par les membres de la tribu ; tout le monde la voit seulement quand
// l'admin l'a validée (rien n'est ajouté sans être reconnu).

// La table est créée au premier besoin (rien n'est modifié ni supprimé si elle existe)
let tablePrete = null;
const tableHistoires = () => {
  tablePrete ||= sequelize.query(`
    CREATE TABLE IF NOT EXISTS "tribu_histoires" (
      "id"               SERIAL        PRIMARY KEY,
      "ethnie"           VARCHAR(120)  NOT NULL,
      "auteur_numero_h"  VARCHAR(64)   NOT NULL,
      "auteur_nom"       VARCHAR(255)  DEFAULT '',
      "titre"            VARCHAR(200)  NOT NULL,
      "contenu"          TEXT          NOT NULL,
      "statut"           VARCHAR(20)   NOT NULL DEFAULT 'en_attente',
      "valide_par"       VARCHAR(64),
      "valide_le"        TIMESTAMPTZ,
      "created_at"       TIMESTAMPTZ   DEFAULT NOW()
    )`).catch((e) => { tablePrete = null; throw e; });
  return tablePrete;
};

// GET /api/racines/histoires — les histoires validées de ma tribu,
// plus les miennes encore en attente (pour que je sache où elles en sont)
router.get('/histoires', authenticate, async (req, res) => {
  try {
    await tableHistoires();
    const ethnie = String(req.user.ethnie || '').trim();
    const moi = req.user.numeroH || req.userId;
    if (!ethnie) return res.json({ success: true, ethnie: null, histoires: [] });
    const histoires = await sequelize.query(
      `SELECT id, ethnie, auteur_numero_h, auteur_nom, titre, contenu, statut, valide_le, created_at
         FROM tribu_histoires
        WHERE ${normaliser('ethnie')} = ${normaliser(':ethnie')}
          AND (statut = 'validee' OR (auteur_numero_h = :moi AND statut = 'en_attente'))
        ORDER BY statut DESC, COALESCE(valide_le, created_at) ASC`,
      { replacements: { ethnie, moi }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, ethnie, histoires });
  } catch (err) {
    console.error('[Racines] Erreur histoires:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/racines/histoires — un membre propose l'histoire de sa tribu
router.post('/histoires', authenticate, async (req, res) => {
  try {
    await tableHistoires();
    const ethnie = String(req.user.ethnie || '').trim();
    if (!ethnie) {
      return res.status(400).json({ success: false, message: 'Renseigne ton ethnie dans ton profil pour écrire l\'histoire de ta tribu.' });
    }
    const titre = String(req.body?.titre || '').trim();
    const contenu = String(req.body?.contenu || '').trim();
    if (titre.length < 3 || titre.length > 200) {
      return res.status(400).json({ success: false, message: 'Le titre doit avoir entre 3 et 200 caractères.' });
    }
    if (contenu.length < 30 || contenu.length > 20000) {
      return res.status(400).json({ success: false, message: 'L\'histoire doit avoir entre 30 et 20 000 caractères.' });
    }
    const auteurNom = [req.user.prenom, req.user.nomFamille].filter(Boolean).join(' ');
    const [ligne] = await sequelize.query(
      `INSERT INTO tribu_histoires (ethnie, auteur_numero_h, auteur_nom, titre, contenu)
       VALUES (:ethnie, :moi, :nom, :titre, :contenu)
       RETURNING id, ethnie, auteur_numero_h, auteur_nom, titre, contenu, statut, created_at`,
      { replacements: { ethnie, moi: req.user.numeroH || req.userId, nom: auteurNom, titre, contenu }, type: sequelize.QueryTypes.SELECT }
    );
    res.status(201).json({ success: true, histoire: ligne });
  } catch (err) {
    console.error('[Racines] Erreur ajout histoire:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur : histoire non enregistrée.' });
  }
});

// GET /api/racines/histoires/a-valider — admin : toutes les histoires en attente
router.get('/histoires/a-valider', authenticate, requireAdmin, async (_req, res) => {
  try {
    await tableHistoires();
    const histoires = await sequelize.query(
      `SELECT id, ethnie, auteur_numero_h, auteur_nom, titre, contenu, statut, created_at
         FROM tribu_histoires WHERE statut = 'en_attente' ORDER BY created_at ASC`,
      { type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, histoires });
  } catch (err) {
    console.error('[Racines] Erreur histoires à valider:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/racines/histoires/:id/decision — admin : { decision: 'valider' | 'refuser' }
router.post('/histoires/:id/decision', authenticate, requireAdmin, async (req, res) => {
  try {
    await tableHistoires();
    const id = parseInt(req.params.id, 10);
    const decision = req.body?.decision;
    if (!Number.isInteger(id) || !['valider', 'refuser'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Décision invalide.' });
    }
    const lignes = await sequelize.query(
      `UPDATE tribu_histoires
          SET statut = :statut, valide_par = :admin, valide_le = NOW()
        WHERE id = :id AND statut = 'en_attente'
        RETURNING id, statut`,
      { replacements: { id, statut: decision === 'valider' ? 'validee' : 'refusee', admin: req.user.numeroH || req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!lignes.length) return res.status(404).json({ success: false, message: 'Histoire introuvable ou déjà traitée.' });
    res.json({ success: true, histoire: lignes[0] });
  } catch (err) {
    console.error('[Racines] Erreur décision histoire:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;
