// Qui peut présenter une personne en difficulté (Zakat, Solidarité) — règle de la
// propriétaire : ce sont ceux qui connaissent les gens sur place.
//  - les 3 chefs d'une famille (Patriarche, Porte-parole, Délégué), pour leur famille ;
//  - les imams d'une mosquée approuvée par l'admin ;
//  - les chefs d'un quartier ou d'une sous-préfecture.
// L'admin peut aussi ajouter quelqu'un et retirer une fiche.
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import QuartierFund from '../models/QuartierFund.js';
import { fondsDe } from './fondsFamille.js';

/** Groupes dont la personne est responsable : [{ cle, type, nom, membres? }]. */
export async function groupesDuResponsable(user) {
  const moi = user?.numeroH;
  if (!moi) return [];
  const groupes = [];

  const { fund, arbre } = await fondsDe(user);
  if (fund && [fund.conseillerNumeroH, fund.gerant1NumeroH, fund.gerant2NumeroH].includes(moi)) {
    groupes.push({ cle: `famille:${arbre.id}`, type: 'famille', nom: `Famille ${fund.nomFamille}`, membres: (arbre.members || []).filter(Boolean) });
  }

  const mosquees = await sequelize.query(
    `SELECT DISTINCT mt.tenant_code AS code, pa.name AS nom
       FROM management_tenants mt
       JOIN professional_accounts pa ON pa.tenant_code = mt.tenant_code
      WHERE pa.type = 'mosque' AND pa.status = 'approved' AND pa.is_active = true
        AND pa.subscription_status::text <> 'blocked' AND mt.is_active = true
        AND (LOWER(mt.owner_numero_h) = LOWER(:moi) OR EXISTS (
              SELECT 1 FROM mosque_imams mi
               WHERE mi.tenant_code = mt.tenant_code AND mi.is_active = true AND LOWER(mi.numero_h) = LOWER(:moi)))`,
    { replacements: { moi }, type: sequelize.QueryTypes.SELECT }
  );
  for (const m of mosquees) groupes.push({ cle: `mosquee:${m.code}`, type: 'mosquee', nom: m.nom });

  const quartiers = await QuartierFund.findAll({
    where: { isActive: true, [Op.or]: [{ chef1NumeroH: moi }, { chef2NumeroH: moi }, { chef3NumeroH: moi }] },
  });
  for (const q of quartiers) {
    groupes.push({ cle: `quartier:${q.id}`, type: 'quartier', nom: `${q.scope === 'quartier' ? 'Quartier' : 'Sous-préfecture'} ${q.locationName || q.location}` });
  }
  return groupes;
}
