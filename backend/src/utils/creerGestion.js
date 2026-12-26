// Création de la Gestion Interne d'un compte pro (code identifiant + établissement
// en base, avec son logo). Jamais pour la formule Visibilité + Rendez-vous.
import { sequelize } from '../config/database.js';
import { compteAGestionInterne } from '../middleware/gestionAccessGuard.js';

export const PREFIXES_GESTION = {
  clinic: 'CLIN', school: 'ECO', enterprise: 'ENT', mosque: 'MSQ', madrasa: 'MDS',
  commerce: 'COM', ngo: 'NGO', journalist: 'JOUR', scientist: 'SCIEN', supplier: 'FOUR',
  security_agency: 'SECU', vendor: 'VENT', producer: 'PROD', broker: 'BROK',
  restaurant: 'REST', transport: 'TRANS', mairie: 'MAIR', beauty: 'BEAU', artisan: 'ARTIS',
  lawyer: 'AVOC', legal_advisor: 'JURI', immobilier: 'IMMO', reseau: 'RESEAU',
};

export const codeGestion = (compte) =>
  compte.tenant_code || `${PREFIXES_GESTION[compte.type] || 'PRO'}-GN-${String(compte.id).padStart(5, '0')}`;

/** Renvoie le code de l'établissement (créé au besoin), ou null si la formule ne l'inclut pas. */
export async function assurerGestion(compte) {
  if (!compte || !(await compteAGestionInterne(compte))) return null;
  const code = codeGestion(compte);
  await sequelize.query(
    `INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, logo_url)
     VALUES (:code, :type, :name, :owner, :logo)
     ON CONFLICT (tenant_code) DO UPDATE SET logo_url = COALESCE(management_tenants.logo_url, EXCLUDED.logo_url)`,
    { replacements: { code, type: compte.type, name: compte.name, owner: compte.ownerNumeroH, logo: compte.photo || null } }
  );
  if (!compte.tenant_code) await compte.update({ tenant_code: code });
  return code;
}
