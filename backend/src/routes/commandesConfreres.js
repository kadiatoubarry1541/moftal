import express from 'express';
import rateLimit from 'express-rate-limit';
import { attraperErreursAsync } from '../utils/routerAsync.js';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { UUID_RE } from '../services/conversationsPro.js';
import {
  ACTIONS_COMMANDE, Refus, TOTAL_MAX, catalogueDe, commandesDe, passerCommande, peutVendre, rangementDe, reglerCatalogue, voirCatalogue,
} from '../services/commandesConfreres.js';

/**
 * /api/confreres/:compteId/commandes — monté par routes/confreres.js, qui a déjà vérifié
 * l'établissement (req.compte : le mien, approuvé, abonnement à jour).
 */
const router = attraperErreursAsync(express.Router());
router.use(rateLimit({
  windowMs: 15 * 60 * 1000, max: 300, keyGenerator: cleLimite, validate: validationLimite,
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
}));

const repondre = (fn) => async (req, res) => {
  try {
    for (const cle of ['lienId', 'id']) if (req.params[cle] && !UUID_RE.test(req.params[cle])) throw new Refus('Commande introuvable.', 404);
    res.json({ success: true, ...(await fn(req)) });
  } catch (e) {
    if (!(e instanceof Refus)) throw e;
    res.status(e.status).json({ success: false, message: e.message, ...(e.code ? { code: e.code } : {}) });
  }
};

router.get('/', repondre(async ({ compte }) => {
  const catalogue = await catalogueDe(compte.id);
  return { ...(await commandesDe(compte.id)), catalogue: { possible: await peutVendre(compte), ouvert: !!catalogue, minimum: catalogue?.minimum || 0 } };
}));

router.put('/catalogue', repondre(async ({ compte, body }) => {
  const minimum = Number(body?.minimum || 0);
  if (typeof body?.ouvert !== 'boolean' || !Number.isInteger(minimum) || minimum < 0 || minimum > TOTAL_MAX) throw new Refus('Montant invalide.');
  await reglerCatalogue(compte, { ouvert: body.ouvert, minimum });
}));

router.get('/catalogue/:lienId', repondre(({ compte, params }) => voirCatalogue(compte, params.lienId)));

router.post('/', repondre(async ({ compte, body }) => {
  if (!UUID_RE.test(String(body?.lienId || ''))) throw new Refus('Commande introuvable.', 404);
  return { id: await passerCommande(compte, body) };
}));

router.get('/:id/rangement', repondre(async ({ compte, params }) => ({ rangement: await rangementDe(compte, params.id) })));

router.post('/:id/:action', repondre(async ({ compte, params, body }) => {
  if (!Object.hasOwn(ACTIONS_COMMANDE, params.action)) throw new Refus('Commande introuvable.', 404);
  await ACTIONS_COMMANDE[params.action](compte, params.id, body || {});
}));

export default router;
