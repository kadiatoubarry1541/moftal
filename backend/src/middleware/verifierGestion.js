import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from './gestionAccessGuard.js';
import { avecAccesEmployes } from '../utils/accesEmployes.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';

const SELECT = sequelize.QueryTypes.SELECT;

/** Le responsable ou un employé de l'établissement :tenantCode (abonnement à jour). */
export const verifierGestion = avecAccesEmployes(async (req, res, next) => {
  try {
    const [t] = await sequelize.query('SELECT * FROM management_tenants WHERE tenant_code = :code', { replacements: { code: req.params.tenantCode }, type: SELECT });
    const proprietaire = t && String(t.owner_numero_h || '').toLowerCase() === String(req.userId || '').toLowerCase();
    const admin = !req.employe && estCompteAdmin(req.user);
    if (!t || (!proprietaire && !admin)) return res.status(403).json({ success: false, message: 'Accès refusé à cet établissement.' });
    req.tenant = t;
    return admin ? next() : enforceGestionAccess(req, res, next);
  } catch (e) { console.error('Accès gestion :', e.message); res.status(500).json({ success: false, message: 'Erreur serveur' }); }
});
