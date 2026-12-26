import { sequelize } from '../config/database.js';

// Un numéro de téléphone = une seule personne : on compare les 9 derniers chiffres
// (« 620 00 00 00 », « +224620000000 » et « 00224 620000000 » sont le même numéro).
const TABLES = { school_staff: 'school_staff', madrasa_staff: 'madrasa_staff' };
const chiffresTel = (v) => String(v || '').replace(/[^0-9]/g, '').slice(-9);

/** Fiche du personnel actif qui a déjà ce téléphone (ou ce NuméroH), sauf `saufId`. */
export async function personnelEnDouble(code, { telephone, numeroH }, saufId = null, table = 'school_staff') {
  const tel = chiffresTel(telephone);
  const nh = String(numeroH || '').trim();
  if (tel.length < 8 && !nh) return null;
  const [doublon] = await sequelize.query(
    `SELECT id, prenom, nom FROM ${TABLES[table]}
      WHERE tenant_code = :code${table === 'school_staff' ? ' AND is_active = true' : ''} AND (:sauf::int IS NULL OR id <> :sauf::int)
        AND ((:tel <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(telephone, ''), '[^0-9]', '', 'g'), 9) = :tel)
          OR (:nh <> '' AND LOWER(COALESCE(numero_h, '')) = LOWER(:nh)))
      LIMIT 1`,
    { replacements: { code, sauf: saufId ? Number(saufId) : null, tel: tel.length >= 8 ? tel : '', nh }, type: sequelize.QueryTypes.SELECT }
  );
  return doublon || null;
}
export const messageDoublonPersonnel = (d) =>
  `Ce numéro est déjà celui de ${[d.prenom, d.nom].filter(Boolean).join(' ') || 'une personne'} dans votre personnel : une personne n'est jamais enregistrée deux fois. Modifiez sa fiche plutôt que d'en créer une nouvelle.`;
