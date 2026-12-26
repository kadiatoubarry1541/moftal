import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { DONNEES_PERSONNELLES } from './suppressionCompte.js';

// Droit d'accès : une personne télécharge tout ce que Moftal garde sur elle.
// Mêmes tables que la suppression du compte, plus ses achats, rendez-vous,
// paiements, annonces et établissements.
const AUTRES = {
  users: ['numero_h'],
  appointments: ['patient_numero_h'],
  payments: ['payer_numero_h'],
  professional_accounts: ['owner_numero_h'],
  exchange_products: ['numero_h'],
  orders: ['buyer_numero_h'],
};
// Ne sortent jamais, même pour la personne elle-même : clés et codes de connexion
const SECRET = /password|mot_de_passe|token|jeton|secret|^code_|^code$|p256dh|^auth$|endpoint|fingerprint/i;
const LIGNES_MAX = 5000;

export async function exporterDonnees(numeroH) {
  const colonnes = await sequelize.query(
    "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'",
    { type: QueryTypes.SELECT });
  const existe = new Set(colonnes.map(({ t, c }) => `${t}.${c}`));
  const donnees = {};
  const incompletes = [];
  for (const [table, cles] of Object.entries({ ...DONNEES_PERSONNELLES, ...AUTRES })) {
    const presentes = cles.filter((c) => existe.has(`${table}.${c}`));
    if (!presentes.length) continue;
    const lignes = await sequelize.query(
      `SELECT * FROM "${table}" WHERE ${presentes.map((c) => `"${c}"::text = :numeroH`).join(' OR ')} LIMIT ${LIGNES_MAX + 1}`,
      { replacements: { numeroH }, type: QueryTypes.SELECT });
    if (!lignes.length) continue;
    if (lignes.length > LIGNES_MAX) { lignes.length = LIGNES_MAX; incompletes.push(table); }
    donnees[table] = lignes.map((l) => Object.fromEntries(Object.entries(l).filter(([c]) => !SECRET.test(c))));
  }
  return { compte: numeroH, exporteLe: new Date().toISOString(), ...(incompletes.length && { incompletes }), donnees };
}
