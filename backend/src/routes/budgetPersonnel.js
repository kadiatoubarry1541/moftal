import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';

/**
 * Mon budget personnel 🔒 (Noyau → carte « Moi » → Mes notes personnelles) :
 * visible uniquement par son auteur. La personne partage chaque revenu en
 * parts (vie de chaque jour, réserve, santé, construire, vieillesse…), chacune
 * avec son pourcentage, puis suit l'argent qu'elle y a mis ou retiré.
 * Tout est enregistré en base ; chaque route ne touche qu'au budget de la
 * personne connectée.
 */
const router = express.Router();
router.use(authenticate);

export const PARTS_MAX = 10;
const NOM_MAX = 60;
const LIBELLE_MAX = 200;
const MONTANT_MAX = 1e13; // bien au-delà de tout revenu réel, évite les débordements
export const DEVISES = ['GNF', 'XOF', 'XAF', 'EUR', 'USD'];

/** Modèle proposé à la première ouverture : 100 % du revenu partagé en 7 parts. */
export const PARTS_PAR_DEFAUT = [
  { cle: 'quotidien', icone: '🍲', nom: 'Vie de chaque jour', pourcentage: 50, intouchable: false },
  { cle: 'reserve', icone: '🛟', nom: 'Réserve en cas de besoin', pourcentage: 10, intouchable: false },
  { cle: 'sante', icone: '🏥', nom: 'Santé', pourcentage: 5, intouchable: false },
  { cle: 'construire', icone: '🏠', nom: 'Construire (maison, terrain, commerce)', pourcentage: 15, intouchable: true },
  { cle: 'vieillesse', icone: '🌅', nom: 'Ma vieillesse', pourcentage: 10, intouchable: true },
  { cle: 'famille', icone: '🤝', nom: 'Famille, entraide et aumône', pourcentage: 5, intouchable: false },
  { cle: 'evenements', icone: '🎉', nom: "Grands moments de l'année", pourcentage: 5, intouchable: false },
];

let tablesPretes = null;
function ensureTables() {
  if (!tablesPretes) {
    tablesPretes = (async () => {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS "budget_personnel" (
          "numero_h"    VARCHAR(255) PRIMARY KEY,
          "revenu"      BIGINT       NOT NULL DEFAULT 0,
          "devise"      VARCHAR(5)   NOT NULL DEFAULT 'GNF',
          "parts"       JSONB        NOT NULL,
          "updated_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS "budget_mouvements" (
          "id"          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
          "numero_h"    VARCHAR(255) NOT NULL,
          "part"        VARCHAR(40)  NOT NULL,
          "type"        VARCHAR(10)  NOT NULL,
          "montant"     BIGINT       NOT NULL,
          "libelle"     TEXT,
          "created_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS idx_budget_mouvements_numero_h ON "budget_mouvements" ("numero_h", "created_at");`
      ).catch(() => {});
    })().catch((err) => { tablesPretes = null; throw err; });
  }
  return tablesPretes;
}

const montantValide = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= MONTANT_MAX ? n : null;
};

/** Vérifie et nettoie la liste des parts envoyée par le site. */
export function nettoyerParts(parts) {
  if (!Array.isArray(parts) || parts.length === 0) return { erreur: 'Ajoutez au moins une part.' };
  if (parts.length > PARTS_MAX) return { erreur: `${PARTS_MAX} parts au maximum.` };
  const vues = new Set();
  const propres = [];
  for (const p of parts) {
    const cle = String(p?.cle || '').trim();
    if (!/^[a-z0-9_]{1,40}$/.test(cle) || vues.has(cle)) return { erreur: 'Une part est mal identifiée. Rechargez la page.' };
    vues.add(cle);
    const nom = String(p?.nom || '').trim().slice(0, NOM_MAX);
    if (!nom) return { erreur: 'Chaque part doit avoir un nom.' };
    const pourcentage = Number(p?.pourcentage);
    if (!Number.isInteger(pourcentage) || pourcentage < 0 || pourcentage > 100) {
      return { erreur: `Le pourcentage de « ${nom} » doit être un nombre entier entre 0 et 100.` };
    }
    const icone = String(p?.icone || '💼').slice(0, 8);
    propres.push({ cle, icone, nom, pourcentage, intouchable: p?.intouchable === true });
  }
  const total = propres.reduce((s, p) => s + p.pourcentage, 0);
  if (total !== 100) return { erreur: `Le total des parts doit faire 100 % (il fait ${total} %).` };
  return { parts: propres };
}

/**
 * Partage un montant selon les pourcentages. Les arrondis vont à la première
 * part (la vie de chaque jour) : la somme des parts vaut toujours le montant.
 */
export function repartir(montant, parts) {
  const lignes = parts.map((p) => ({ cle: p.cle, montant: Math.floor((montant * p.pourcentage) / 100) }));
  const reste = montant - lignes.reduce((s, l) => s + l.montant, 0);
  const premiere = lignes.find((l, i) => parts[i].pourcentage > 0) || lignes[0];
  premiere.montant += reste;
  return lignes.filter((l) => l.montant > 0);
}

async function lirePlan(numeroH) {
  const [[ligne]] = await sequelize.query(
    `SELECT revenu, devise, parts FROM budget_personnel WHERE numero_h = :numeroH`,
    { replacements: { numeroH } }
  );
  if (!ligne) return { revenu: 0, devise: 'GNF', parts: PARTS_PAR_DEFAUT, enregistre: false };
  return { revenu: Number(ligne.revenu), devise: ligne.devise, parts: ligne.parts, enregistre: true };
}

async function lireSoldes(numeroH) {
  const [lignes] = await sequelize.query(
    `SELECT part, SUM(CASE WHEN type = 'depot' THEN montant ELSE -montant END)::bigint AS solde
       FROM budget_mouvements WHERE numero_h = :numeroH GROUP BY part`,
    { replacements: { numeroH } }
  );
  return Object.fromEntries(lignes.map((l) => [l.part, Number(l.solde)]));
}

async function lireMouvements(numeroH) {
  const [lignes] = await sequelize.query(
    `SELECT id, part, type, montant, libelle, created_at AS "createdAt"
       FROM budget_mouvements WHERE numero_h = :numeroH ORDER BY created_at DESC LIMIT 100`,
    { replacements: { numeroH } }
  );
  return lignes.map((l) => ({ ...l, montant: Number(l.montant) }));
}

async function etatComplet(numeroH) {
  const [plan, soldes, mouvements] = await Promise.all([lirePlan(numeroH), lireSoldes(numeroH), lireMouvements(numeroH)]);
  return { success: true, plan, soldes, mouvements };
}

// GET /api/budget-personnel → mon plan, le solde de chaque part et mes derniers mouvements
router.get('/', async (req, res) => {
  try {
    await ensureTables();
    res.json(await etatComplet(req.user.numeroH));
  } catch (error) {
    console.error('budget personnel (lecture):', error.message);
    res.status(500).json({ success: false, message: 'Impossible de charger votre budget. Réessayez.' });
  }
});

// PUT /api/budget-personnel → enregistrer mon revenu, ma devise et mes parts
router.put('/', async (req, res) => {
  try {
    const revenu = Math.round(Number(req.body?.revenu ?? 0));
    if (!Number.isFinite(revenu) || revenu < 0 || revenu > MONTANT_MAX) {
      return res.status(400).json({ success: false, message: 'Le revenu doit être un montant positif.' });
    }
    const devise = DEVISES.includes(req.body?.devise) ? req.body.devise : 'GNF';
    const { parts, erreur } = nettoyerParts(req.body?.parts);
    if (erreur) return res.status(400).json({ success: false, message: erreur });

    await ensureTables();
    const numeroH = req.user.numeroH;
    // Une part retirée ne doit pas emporter d'argent avec elle
    const [soldes, ancien] = await Promise.all([lireSoldes(numeroH), lirePlan(numeroH)]);
    const cles = new Set(parts.map((p) => p.cle));
    for (const [cle, solde] of Object.entries(soldes)) {
      if (solde !== 0 && !cles.has(cle)) {
        const nom = ancien.parts.find((p) => p.cle === cle)?.nom || cle;
        return res.status(400).json({
          success: false,
          message: `La part « ${nom} » contient encore de l'argent : retirez-le ou déplacez-le avant de la supprimer.`,
        });
      }
    }

    await sequelize.query(
      `INSERT INTO budget_personnel (numero_h, revenu, devise, parts, updated_at)
       VALUES (:numeroH, :revenu, :devise, CAST(:parts AS JSONB), NOW())
       ON CONFLICT (numero_h) DO UPDATE
         SET revenu = EXCLUDED.revenu, devise = EXCLUDED.devise, parts = EXCLUDED.parts, updated_at = NOW()`,
      { replacements: { numeroH, revenu, devise, parts: JSON.stringify(parts) } }
    );
    res.json(await etatComplet(numeroH));
  } catch (error) {
    console.error('budget personnel (plan):', error.message);
    res.status(500).json({ success: false, message: "Votre budget n'a pas été enregistré. Réessayez." });
  }
});

// POST /api/budget-personnel/repartir → « J'ai reçu de l'argent » : partagé dans toutes les parts
router.post('/repartir', async (req, res) => {
  try {
    const montant = montantValide(req.body?.montant);
    if (!montant) return res.status(400).json({ success: false, message: 'Indiquez le montant reçu.' });
    const libelle = String(req.body?.libelle || '').trim().slice(0, LIBELLE_MAX) || 'Revenu reçu';
    await ensureTables();
    const numeroH = req.user.numeroH;
    const plan = await lirePlan(numeroH);
    if (!plan.enregistre) {
      return res.status(400).json({ success: false, message: "Enregistrez d'abord vos parts, puis répartissez votre argent." });
    }
    const lignes = repartir(montant, plan.parts);
    await sequelize.transaction(async (transaction) => {
      for (const l of lignes) {
        await sequelize.query(
          `INSERT INTO budget_mouvements (numero_h, part, type, montant, libelle) VALUES (:numeroH, :part, 'depot', :montant, :libelle)`,
          { replacements: { numeroH, part: l.cle, montant: l.montant, libelle }, transaction }
        );
      }
    });
    res.status(201).json(await etatComplet(numeroH));
  } catch (error) {
    console.error('budget personnel (répartition):', error.message);
    res.status(500).json({ success: false, message: "La répartition n'a pas été enregistrée. Réessayez." });
  }
});

// POST /api/budget-personnel/mouvements → mettre ou retirer de l'argent dans une part
router.post('/mouvements', async (req, res) => {
  try {
    const type = req.body?.type;
    if (type !== 'depot' && type !== 'retrait') return res.status(400).json({ success: false, message: 'Mouvement inconnu.' });
    const montant = montantValide(req.body?.montant);
    if (!montant) return res.status(400).json({ success: false, message: 'Indiquez un montant.' });
    const libelle = String(req.body?.libelle || '').trim().slice(0, LIBELLE_MAX) || null;
    await ensureTables();
    const numeroH = req.user.numeroH;
    const plan = await lirePlan(numeroH);
    const part = plan.parts.find((p) => p.cle === req.body?.part);
    if (!plan.enregistre || !part) return res.status(400).json({ success: false, message: 'Part inconnue.' });

    if (type === 'retrait') {
      const solde = (await lireSoldes(numeroH))[part.cle] || 0;
      if (montant > solde) {
        return res.status(400).json({ success: false, message: `La part « ${part.nom} » ne contient pas assez d'argent pour ce retrait.` });
      }
      if (part.intouchable && req.body?.confirmeIntouchable !== true) {
        return res.status(400).json({ success: false, message: `« ${part.nom} » est une part à ne jamais toucher. Confirmez le retrait.` });
      }
    }
    await sequelize.query(
      `INSERT INTO budget_mouvements (numero_h, part, type, montant, libelle) VALUES (:numeroH, :part, :type, :montant, :libelle)`,
      { replacements: { numeroH, part: part.cle, type, montant, libelle } }
    );
    res.status(201).json(await etatComplet(numeroH));
  } catch (error) {
    console.error('budget personnel (mouvement):', error.message);
    res.status(500).json({ success: false, message: "Le mouvement n'a pas été enregistré. Réessayez." });
  }
});

// DELETE /api/budget-personnel/mouvements/:id → annuler un mouvement saisi par erreur
router.delete('/mouvements/:id', async (req, res) => {
  try {
    await ensureTables();
    const numeroH = req.user.numeroH;
    const [[mouvement]] = await sequelize.query(
      `SELECT part, type, montant FROM budget_mouvements WHERE id::text = :id AND numero_h = :numeroH`,
      { replacements: { id: req.params.id, numeroH } }
    );
    if (!mouvement) return res.status(404).json({ success: false, message: 'Mouvement introuvable.' });
    // Annuler un dépôt déjà dépensé rendrait la part négative
    if (mouvement.type === 'depot') {
      const solde = (await lireSoldes(numeroH))[mouvement.part] || 0;
      if (Number(mouvement.montant) > solde) {
        return res.status(400).json({ success: false, message: "Cet argent a déjà été retiré de la part : annulez d'abord le retrait." });
      }
    }
    await sequelize.query(
      `DELETE FROM budget_mouvements WHERE id::text = :id AND numero_h = :numeroH`,
      { replacements: { id: req.params.id, numeroH } }
    );
    res.json(await etatComplet(numeroH));
  } catch (error) {
    console.error('budget personnel (annulation):', error.message);
    res.status(500).json({ success: false, message: "Le mouvement n'a pas été annulé. Réessayez." });
  }
});

export default router;
