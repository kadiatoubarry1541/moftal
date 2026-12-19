import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';

/**
 * Mon emploi du temps 🔒 (Noyau → carte « Moi » → Mes notes personnelles) :
 * la semaine type de la personne, jour par jour et heure par heure. Visible
 * uniquement par son auteur ; tout est enregistré en base et chaque route ne
 * touche qu'aux activités de la personne connectée.
 * Jours : 0 = lundi … 6 = dimanche.
 */
const router = express.Router();
router.use(authenticate);

const TEXTE_MAX = 300;
export const ACTIVITES_MAX = 300;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

let tablePrete = null;
function ensureTable() {
  if (!tablePrete) {
    tablePrete = (async () => {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS "emploi_du_temps" (
          "id"          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          "numero_h"    VARCHAR(255) NOT NULL,
          "jour"        SMALLINT     NOT NULL,
          "heure_debut" VARCHAR(5)   NOT NULL,
          "heure_fin"   VARCHAR(5),
          "texte"       TEXT         NOT NULL,
          "created_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          "updated_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS idx_emploi_du_temps_numero_h ON "emploi_du_temps" ("numero_h", "jour");`
      ).catch(() => {});
    })().catch((err) => { tablePrete = null; throw err; });
  }
  return tablePrete;
}

const COLONNES = `id, jour, heure_debut AS "heureDebut", heure_fin AS "heureFin", texte`;

const lire = async (numeroH) => {
  const [activites] = await sequelize.query(
    `SELECT ${COLONNES} FROM emploi_du_temps WHERE numero_h = :numeroH ORDER BY jour, heure_debut, created_at`,
    { replacements: { numeroH } }
  );
  return activites;
};

/** Vérifie heure de début, heure de fin (facultative) et texte. */
export function verifierActivite(corps) {
  const heureDebut = String(corps?.heureDebut || '');
  const heureFin = corps?.heureFin ? String(corps.heureFin) : null;
  const texte = typeof corps?.texte === 'string' ? corps.texte.trim() : '';
  if (!HEURE.test(heureDebut)) return { erreur: "Indiquez l'heure de début." };
  if (heureFin && !HEURE.test(heureFin)) return { erreur: "L'heure de fin n'est pas valable." };
  if (heureFin && heureFin <= heureDebut) return { erreur: "L'heure de fin doit venir après l'heure de début." };
  if (!texte) return { erreur: "Écrivez ce que vous ferez." };
  if (texte.length > TEXTE_MAX) return { erreur: `${TEXTE_MAX} caractères au maximum.` };
  return { heureDebut, heureFin, texte };
}

const jourValide = (j) => Number.isInteger(j) && j >= 0 && j <= 6;

// GET /api/emploi-du-temps → toute ma semaine
router.get('/', async (req, res) => {
  try {
    await ensureTable();
    res.json({ success: true, activites: await lire(req.user.numeroH) });
  } catch (error) {
    console.error('emploi du temps (lecture):', error.message);
    res.status(500).json({ success: false, message: 'Impossible de charger votre emploi du temps. Réessayez.' });
  }
});

// POST /api/emploi-du-temps → ajouter une activité, sur un ou plusieurs jours
router.post('/', async (req, res) => {
  try {
    const jours = [...new Set(Array.isArray(req.body?.jours) ? req.body.jours : [])];
    if (!jours.length || !jours.every(jourValide)) {
      return res.status(400).json({ success: false, message: 'Choisissez au moins un jour.' });
    }
    const { erreur, heureDebut, heureFin, texte } = verifierActivite(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    await ensureTable();
    const numeroH = req.user.numeroH;
    const [[{ total }]] = await sequelize.query(
      `SELECT COUNT(*)::int AS total FROM emploi_du_temps WHERE numero_h = :numeroH`,
      { replacements: { numeroH } }
    );
    if (total + jours.length > ACTIVITES_MAX) {
      return res.status(400).json({ success: false, message: `${ACTIVITES_MAX} activités au maximum : supprimez-en pour en ajouter.` });
    }
    await sequelize.transaction(async (transaction) => {
      for (const jour of jours) {
        await sequelize.query(
          `INSERT INTO emploi_du_temps (numero_h, jour, heure_debut, heure_fin, texte)
           VALUES (:numeroH, :jour, :heureDebut, :heureFin, :texte)`,
          { replacements: { numeroH, jour, heureDebut, heureFin, texte }, transaction }
        );
      }
    });
    res.status(201).json({ success: true, activites: await lire(numeroH) });
  } catch (error) {
    console.error('emploi du temps (ajout):', error.message);
    res.status(500).json({ success: false, message: "L'activité n'a pas été enregistrée. Réessayez." });
  }
});

// PUT /api/emploi-du-temps/:id → modifier une activité
router.put('/:id', async (req, res) => {
  try {
    const { erreur, heureDebut, heureFin, texte } = verifierActivite(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    await ensureTable();
    const numeroH = req.user.numeroH;
    const [lignes] = await sequelize.query(
      `UPDATE emploi_du_temps SET heure_debut = :heureDebut, heure_fin = :heureFin, texte = :texte, updated_at = NOW()
       WHERE id::text = :id AND numero_h = :numeroH RETURNING id`,
      { replacements: { id: req.params.id, numeroH, heureDebut, heureFin, texte } }
    );
    if (!lignes.length) return res.status(404).json({ success: false, message: 'Activité introuvable.' });
    res.json({ success: true, activites: await lire(numeroH) });
  } catch (error) {
    console.error('emploi du temps (modification):', error.message);
    res.status(500).json({ success: false, message: "La modification n'a pas été enregistrée. Réessayez." });
  }
});

// DELETE /api/emploi-du-temps/:id → supprimer une activité
router.delete('/:id', async (req, res) => {
  try {
    await ensureTable();
    const numeroH = req.user.numeroH;
    const [lignes] = await sequelize.query(
      `DELETE FROM emploi_du_temps WHERE id::text = :id AND numero_h = :numeroH RETURNING id`,
      { replacements: { id: req.params.id, numeroH } }
    );
    if (!lignes.length) return res.status(404).json({ success: false, message: 'Activité introuvable.' });
    res.json({ success: true, activites: await lire(numeroH) });
  } catch (error) {
    console.error('emploi du temps (suppression):', error.message);
    res.status(500).json({ success: false, message: "L'activité n'a pas été supprimée. Réessayez." });
  }
});

export default router;
