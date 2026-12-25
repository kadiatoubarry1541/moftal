// Paramètres des gestions internes : PUT /:tenantCode/settings
// Renseignements de l'établissement (nom, logo, description, contact, horaires,
// téléphone d'urgence), enregistrés dans management_tenants puis recopiés sur
// le compte pro. Réservé au propriétaire et au co-responsable « tous les droits ».
import { sequelize } from '../config/database.js';
import { syncAccountFromTenant } from './tenantSync.js';
import { refusContact } from './filtreContacts.js';
import { estUrgence } from './contactsPro.js';
import { ensureTenantExtraColumns } from '../routes/clinic-management.js';

const CHAMPS = ['address', 'phone', 'email', 'description', 'horaires', 'phone_urgence'];

/** Enregistre les renseignements reçus. Un champ absent de l'envoi garde sa valeur (avant, il était effacé). */
export async function enregistrerParametres(req, res) {
  try {
    await ensureTenantExtraColumns();
    const code = req.params.tenantCode;
    const { name, logo_url } = req.body || {};
    // Ni numéro ni e-mail dans les textes publics du site (règle 5 ; sauf urgences)
    const refus = estUrgence(req.tenant?.type) ? null : refusContact(name, req.body?.description, req.body?.horaires, req.body?.address);
    if (refus) return res.status(400).json({ success: false, message: refus });

    const recus = CHAMPS.filter((c) => req.body?.[c] !== undefined);
    const valeurs = Object.fromEntries(recus.map((c) => [c, String(req.body[c] ?? '').trim() || null]));
    await sequelize.query(
      `UPDATE management_tenants SET
        ${['name = COALESCE(:name, name)', "logo_url = COALESCE(NULLIF(:logo, ''), logo_url)", ...recus.map((c) => `${c} = :${c}`)].join(', ')}
       WHERE tenant_code = :code`,
      { replacements: { ...valeurs, name: String(name || '').trim() || null, logo: logo_url || null, code } }
    );
    const [updated] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code = :code LIMIT 1`,
      { replacements: { code }, type: sequelize.QueryTypes.SELECT }
    );
    await syncAccountFromTenant(code);
    res.json({ success: true, tenant: updated });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

export function ajouterRouteParametres(router, gardes) {
  router.put('/:tenantCode/settings', ...gardes, async (req, res) => {
    if (req.employe && req.employe.niveau !== 'total') {
      return res.status(403).json({ success: false, message: "Seul le propriétaire peut modifier les renseignements de l'établissement." });
    }
    return enregistrerParametres(req, res);
  });
}
