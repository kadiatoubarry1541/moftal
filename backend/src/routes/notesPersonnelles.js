import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';

/**
 * Mes notes personnelles 🔒 (Noyau → carte « Moi ») : visibles uniquement par
 * leur auteur. Chaque note est rangée dans une rubrique (ma sécurité, mon
 * conjoint, ma mère…) et dans un bloc : « à faire » ou « à ne jamais faire ».
 * Tout est enregistré en base ; personne d'autre ne peut les lire.
 */
const router = express.Router();
router.use(authenticate);

export const RUBRIQUES_NOTES = ['securite', 'conjoint', 'mere', 'pere', 'soeurs', 'freres', 'famille'];
export const BLOCS_NOTES = ['a_faire', 'a_eviter'];
const TEXTE_MAX = 2000;
const NOTES_MAX = 500;

let tablePrete = null;
function ensureNotesPersonnelles() {
  if (!tablePrete) {
    tablePrete = (async () => {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS "notes_personnelles" (
          "id"          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          "numero_h"    VARCHAR(255) NOT NULL,
          "rubrique"    VARCHAR(30)  NOT NULL,
          "bloc"        VARCHAR(20)  NOT NULL,
          "texte"       TEXT         NOT NULL,
          "fait"        BOOLEAN      NOT NULL DEFAULT FALSE,
          "created_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          "updated_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS idx_notes_perso_numero_h ON "notes_personnelles" ("numero_h");`
      ).catch(() => {});
    })().catch((err) => { tablePrete = null; throw err; });
  }
  return tablePrete;
}

const COLONNES = `id, rubrique, bloc, texte, fait, created_at AS "createdAt", updated_at AS "updatedAt"`;

const lireNotes = async (numeroH) => {
  const [notes] = await sequelize.query(
    `SELECT ${COLONNES} FROM notes_personnelles WHERE numero_h = :numeroH ORDER BY created_at ASC`,
    { replacements: { numeroH } }
  );
  return notes;
};

const nettoyerTexte = (valeur) => (typeof valeur === 'string' ? valeur.trim() : '');

// GET /api/notes-personnelles → toutes mes notes
router.get('/', async (req, res) => {
  try {
    await ensureNotesPersonnelles();
    res.json({ success: true, notes: await lireNotes(req.user.numeroH) });
  } catch (error) {
    console.error('notes personnelles (lecture):', error.message);
    res.status(500).json({ success: false, message: 'Impossible de charger vos notes. Réessayez.' });
  }
});

// POST /api/notes-personnelles → ajouter une note
router.post('/', async (req, res) => {
  try {
    const { rubrique, bloc } = req.body || {};
    const texte = nettoyerTexte(req.body?.texte);
    if (!RUBRIQUES_NOTES.includes(rubrique) || !BLOCS_NOTES.includes(bloc)) {
      return res.status(400).json({ success: false, message: 'Rubrique ou bloc inconnu.' });
    }
    if (!texte) return res.status(400).json({ success: false, message: 'Écrivez votre note avant de l\'enregistrer.' });
    if (texte.length > TEXTE_MAX) {
      return res.status(400).json({ success: false, message: `Une note fait au plus ${TEXTE_MAX} caractères.` });
    }
    await ensureNotesPersonnelles();
    const [[{ total }]] = await sequelize.query(
      `SELECT COUNT(*)::int AS total FROM notes_personnelles WHERE numero_h = :numeroH`,
      { replacements: { numeroH: req.user.numeroH } }
    );
    if (total >= NOTES_MAX) {
      return res.status(400).json({ success: false, message: `Vous avez atteint ${NOTES_MAX} notes : supprimez-en une pour en ajouter.` });
    }
    const [[note]] = await sequelize.query(
      `INSERT INTO notes_personnelles (numero_h, rubrique, bloc, texte)
       VALUES (:numeroH, :rubrique, :bloc, :texte) RETURNING ${COLONNES}`,
      { replacements: { numeroH: req.user.numeroH, rubrique, bloc, texte } }
    );
    res.status(201).json({ success: true, note });
  } catch (error) {
    console.error('notes personnelles (ajout):', error.message);
    res.status(500).json({ success: false, message: 'La note n\'a pas été enregistrée. Réessayez.' });
  }
});

// PUT /api/notes-personnelles/:id → modifier le texte ou cocher « fait »
router.put('/:id', async (req, res) => {
  try {
    const champs = [];
    const valeurs = { id: req.params.id, numeroH: req.user.numeroH };
    if (req.body?.texte !== undefined) {
      const texte = nettoyerTexte(req.body.texte);
      if (!texte) return res.status(400).json({ success: false, message: 'Une note ne peut pas être vide.' });
      if (texte.length > TEXTE_MAX) {
        return res.status(400).json({ success: false, message: `Une note fait au plus ${TEXTE_MAX} caractères.` });
      }
      champs.push('texte = :texte');
      valeurs.texte = texte;
    }
    if (req.body?.fait !== undefined) {
      champs.push('fait = :fait');
      valeurs.fait = req.body.fait === true;
    }
    if (!champs.length) return res.status(400).json({ success: false, message: 'Rien à modifier.' });
    await ensureNotesPersonnelles();
    const [notes] = await sequelize.query(
      `UPDATE notes_personnelles SET ${champs.join(', ')}, updated_at = NOW()
       WHERE id::text = :id AND numero_h = :numeroH RETURNING ${COLONNES}`,
      { replacements: valeurs }
    );
    if (!notes.length) return res.status(404).json({ success: false, message: 'Note introuvable.' });
    res.json({ success: true, note: notes[0] });
  } catch (error) {
    console.error('notes personnelles (modification):', error.message);
    res.status(500).json({ success: false, message: 'La modification n\'a pas été enregistrée. Réessayez.' });
  }
});

// DELETE /api/notes-personnelles/:id → supprimer une note
router.delete('/:id', async (req, res) => {
  try {
    await ensureNotesPersonnelles();
    const [notes] = await sequelize.query(
      `DELETE FROM notes_personnelles WHERE id::text = :id AND numero_h = :numeroH RETURNING id`,
      { replacements: { id: req.params.id, numeroH: req.user.numeroH } }
    );
    if (!notes.length) return res.status(404).json({ success: false, message: 'Note introuvable.' });
    res.json({ success: true });
  } catch (error) {
    console.error('notes personnelles (suppression):', error.message);
    res.status(500).json({ success: false, message: 'La note n\'a pas été supprimée. Réessayez.' });
  }
});

export default router;
