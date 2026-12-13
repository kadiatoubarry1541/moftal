import express from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.js';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { coordonneesValides } from '../utils/positionPro.js';
import { adresseDuPoint, rechercherLieu } from '../utils/geocodage.js';

/**
 * Adresse d'un point et recherche d'un lieu, pour la carte de Moftal.
 * Le téléphone passe par notre serveur : un seul service de carte, une demande
 * par seconde au plus, réponses gardées en mémoire (utils/geocodage.js).
 */
const router = express.Router();
router.use(authenticate);
router.use(rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: { success: false, message: 'Trop de demandes, patientez une minute.' },
  keyGenerator: cleLimite,
  validate: validationLimite,
}));

// GET /api/geo/adresse?lat=..&lng=..
router.get('/adresse', async (req, res) => {
  const { lat, lng } = req.query;
  if (!coordonneesValides(lat, lng)) return res.status(400).json({ success: false, message: 'Position invalide.' });
  const lieu = await adresseDuPoint(lat, lng);
  res.json({ success: true, adresse: lieu?.adresse || null, quartier: lieu?.quartier || null });
});

// GET /api/geo/recherche?q=Kipé, Conakry
router.get('/recherche', async (req, res) => {
  const lieu = await rechercherLieu(req.query.q);
  if (!lieu) return res.status(404).json({ success: false, message: 'Lieu introuvable. Essayez un autre nom (quartier, ville, pays).' });
  res.json({ success: true, lieu });
});

export default router;
