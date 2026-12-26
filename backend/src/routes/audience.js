import express from 'express';
import rateLimit from 'express-rate-limit';
import { adresseVisiteur, validationLimite } from '../utils/cleLimite.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { compterVue, lireAudience } from '../services/audience.js';

const router = express.Router();

// L'adresse ne sert qu'à limiter les envois (en mémoire) : elle n'est jamais enregistrée
const limite = rateLimit({
  windowMs: 15 * 60 * 1000, max: 200, standardHeaders: false, legacyHeaders: false,
  keyGenerator: (req) => `audience:${adresseVisiteur(req)}`, validate: validationLimite,
});

router.post('/', limite, (req, res) => {
  if (!compterVue(req.body?.page, req.body?.nouveau === true)) {
    return res.status(400).json({ success: false, message: 'Page inconnue.' });
  }
  res.status(204).end();
});

router.get('/admin', authenticate, requireAdmin, async (req, res) => {
  try {
    const jours = [7, 30, 90].includes(Number(req.query.jours)) ? Number(req.query.jours) : 30;
    res.json({ success: true, ...(await lireAudience(jours)) });
  } catch (e) {
    console.error('audience/admin:', e.message);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;
