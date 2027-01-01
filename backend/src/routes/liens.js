import express from 'express';
import rateLimit from 'express-rate-limit';
import { timingSafeEqual } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { avecAccesEmployes, estMembreEcoleDeLaGestion, estEmployeDeLaGestion } from '../utils/accesEmployes.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import { SECTEURS, assurerLiens, trouverParNom } from '../utils/liensEtablissement.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';

// Liens officiels des établissements (voir utils/liensEtablissement.js)
const router = express.Router();
const SELECT = sequelize.QueryTypes.SELECT;
const erreur = (res, e) => { console.error('liens:', e.message); return res.status(500).json({ success: false, message: 'Erreur serveur' }); };

// GET /api/liens/site/:secteur/:nom — lien public → page du site
router.get('/site/:secteur/:nom', async (req, res) => {
  try {
    const l = await trouverParNom(req.params.secteur, req.params.nom);
    if (!l || !SECTEURS[l.type]) return res.status(404).json({ success: false, message: 'Établissement introuvable.' });
    res.json({ success: true, chemin: `/${SECTEURS[l.type].vitrine}/${l.tenant_code}` });
  } catch (e) { erreur(res, e); }
});

// GET /api/liens/rendez-vous/:tenantCode — compte à qui demander un rendez-vous
// (null si ce secteur travaille par commande)
router.get('/rendez-vous/:tenantCode', async (req, res) => {
  try {
    const compte = await ProfessionalAccount.findOne({ where: { tenant_code: req.params.tenantCode, status: 'approved', isActive: true } });
    const ouvert = compte && compte.subscriptionStatus !== 'blocked' && SECTEURS[compte.type]?.rendezVous;
    res.json({ success: true, compteId: ouvert ? compte.id : null });
  } catch (e) { erreur(res, e); }
});

// Essais limités : personne ne peut deviner une clé en essayant au hasard
const limiteGestion = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
  message: { success: false, message: 'Trop d\'essais. Réessayez dans 15 minutes.' },
});
const memeTexte = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// GET /api/liens/gestion/:secteur/:nom/:jeton — lien privé → gestion.
// Toujours la même réponse quand c'est refusé : on ne dit jamais ce qui est faux.
router.get('/gestion/:secteur/:nom/:jeton', limiteGestion, authenticate, async (req, res) => {
  const refus = () => res.status(404).json({ success: false, message: 'Ce lien n\'est pas valable pour votre compte.' });
  try {
    const l = await trouverParNom(req.params.secteur, req.params.nom);
    const secteur = l && SECTEURS[l.type];
    if (!secteur) return refus();
    const attendu = `${String(l.numero).padStart(3, '0')}-${l.cle}`;
    if (!memeTexte(String(req.params.jeton).toLowerCase(), attendu)) return refus();
    const nh = String(req.user?.numeroH || req.userId || '');
    const [t] = await sequelize.query('SELECT owner_numero_h FROM management_tenants WHERE tenant_code = :code',
      { replacements: { code: l.tenant_code }, type: SELECT });
    const api = { school: 'school', madrasa: 'madrasa', clinic: 'clinic', health_worker: 'clinic' }[l.type] || 'site';
    const url = `/api/${api}-mgmt/${encodeURIComponent(l.tenant_code)}/`;
    const autorise = estCompteAdmin(req.user)
      || (nh && String(t?.owner_numero_h || '').toLowerCase() === nh.toLowerCase())
      || await estEmployeDeLaGestion(nh, url)
      || await estMembreEcoleDeLaGestion(nh, url);
    if (!autorise) return refus();
    res.json({ success: true, chemin: `/${secteur.gestion}/${l.tenant_code}` });
  } catch (e) { erreur(res, e); }
});

// GET /api/liens/etablissement/:tenantCode — les deux liens, pour le responsable et l'admin.
// Le lien privé n'est donné qu'au propriétaire, au co-responsable et à l'admin.
const verifierResponsable = avecAccesEmployes(async (req, res, next) => {
  try {
    const [t] = await sequelize.query('SELECT owner_numero_h, name FROM management_tenants WHERE tenant_code = :code',
      { replacements: { code: req.params.tenantCode }, type: SELECT });
    const proprietaire = t && String(t.owner_numero_h || '').toLowerCase() === String(req.userId || '').toLowerCase();
    if (!t || (!proprietaire && !estCompteAdmin(req.user))) {
      return res.status(403).json({ success: false, message: 'Accès refusé à cet établissement.' });
    }
    req.tenant = t;
    next();
  } catch (e) { erreur(res, e); }
});
router.get('/etablissement/:tenantCode', authenticate, verifierResponsable, async (req, res) => {
  try {
    const liens = await assurerLiens(req.params.tenantCode);
    if (!liens) return res.status(404).json({ success: false, message: 'Pas de lien pour ce secteur.' });
    const responsable = !req.employe || req.employe.niveau === 'total';
    res.json({ success: true, nom: req.tenant.name, vitrine: liens.vitrine, gestion: responsable ? liens.gestion : null });
  } catch (e) { erreur(res, e); }
});

export default router;
