import rateLimit from 'express-rate-limit';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';

// Formulaires ouverts à tous, sans compte (demande de rendez-vous, pré-inscription,
// commande, message, avis) : un robot pouvait en envoyer 500 par quart d'heure et
// noyer un établissement de fausses demandes et de notifications.
export const FORMULAIRES_PUBLICS = [
  '/api/clinic-public/:tenantCode/quick-request',
  '/api/commerce-public/:tenantCode/reviews',
  '/api/pro-public/demande/:tenantCode',
  '/api/pro-public/school/:tenantCode/enroll-request',
  '/api/pro-public/restaurant/:tenantCode/commande',
  '/api/pro-public/immobilier/:tenantCode/demande',
];

const MESSAGE = { success: false, message: "Trop d'envois en peu de temps. Réessayez dans quelques minutes." };
const base = { windowMs: 15 * 60 * 1000, validate: validationLimite, standardHeaders: true, legacyHeaders: false, message: MESSAGE };

// Beaucoup de téléphones partagent la même adresse chez un opérateur : la limite
// est donc comptée par établissement, avec un total plus large pour l'ensemble.
export const limiteParEtablissement = rateLimit({
  ...base, max: 10,
  keyGenerator: (req) => `formulaire:${String(req.params?.tenantCode || '').toLowerCase()}:${cleLimite(req)}`,
});
export const limiteTotale = rateLimit({ ...base, max: 40, keyGenerator: (req) => `formulaires:${cleLimite(req)}` });
