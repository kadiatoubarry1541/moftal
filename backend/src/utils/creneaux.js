// Créneaux libres : le pro règle ses heures, le client choisit une heure vraiment
// disponible et le rendez-vous est confirmé tout de suite.
// Conakry est à l'heure UTC : toutes les heures sont calculées en UTC.
import { sequelize } from '../config/database.js';
import { uneSeuleFois } from './uneSeuleFois.js';

const SELECT = sequelize.QueryTypes.SELECT;
export const JOURS_OUVERTS = 30;      // le client voit les 30 prochains jours
const DELAI_MINUTES = 60;             // jamais un rendez-vous dans moins d'une heure
export const DUREES = [15, 20, 30, 45, 60, 90, 120];
const JOUR_MS = 86400000;

const preparer = () => uneSeuleFois('pro_creneaux', () => sequelize.query(`
  CREATE TABLE IF NOT EXISTS pro_creneaux (
    pro_account_id  UUID PRIMARY KEY,
    actif           BOOLEAN NOT NULL DEFAULT false,
    duree           INTEGER NOT NULL DEFAULT 30,
    places          INTEGER NOT NULL DEFAULT 1,
    semaine         JSONB NOT NULL DEFAULT '{}',
    fermes          JSONB NOT NULL DEFAULT '[]',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`));

/** « 9:05 », « 09h05 » ou « 9h » → minutes depuis minuit ; null si illisible. */
export function enMinutes(heure) {
  const m = /^\s*(\d{1,2})\s*[:hH]\s*(\d{2})?/.exec(String(heure ?? ''));
  const total = m ? +m[1] * 60 + +(m[2] || 0) : NaN;
  return m && +(m[2] || 0) < 60 && total <= 1440 ? total : null;
}
const enHeure = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const enJour = (ms) => new Date(ms).toISOString().slice(0, 10);
const estJour = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j) && !Number.isNaN(Date.parse(j)) && enJour(Date.parse(j)) === j;

/** Vérifie ce que le pro a réglé : { reglages } ou { erreur }. */
export function verifierReglages(corps) {
  const duree = Number(corps?.duree);
  const places = Number(corps?.places ?? 1);
  if (!DUREES.includes(duree)) return { erreur: "Choisissez la durée d'un rendez-vous." };
  if (!Number.isInteger(places) || places < 1 || places > 20) return { erreur: 'Le nombre de clients en même temps doit être entre 1 et 20.' };
  const semaine = {};
  for (let j = 0; j < 7; j += 1) {
    const plages = [];
    for (const p of (Array.isArray(corps?.semaine?.[j]) ? corps.semaine[j] : []).slice(0, 3)) {
      const debut = enMinutes(p?.[0]);
      const fin = enMinutes(p?.[1]);
      if (debut === null || fin === null || fin <= debut) return { erreur: "L'heure de fin doit être après l'heure de début." };
      if (fin - debut < duree) return { erreur: "Une plage d'ouverture est plus courte qu'un rendez-vous." };
      plages.push([debut, fin]);
    }
    plages.sort((a, b) => a[0] - b[0]);
    if (plages.some((p, i) => i && p[0] < plages[i - 1][1])) return { erreur: 'Deux plages du même jour se chevauchent.' };
    if (plages.length) semaine[j] = plages.map(([a, b]) => [enHeure(a), enHeure(b)]);
  }
  const actif = corps?.actif === true;
  if (actif && !Object.keys(semaine).length) return { erreur: 'Choisissez au moins un jour de travail.' };
  const fermes = [...new Set((Array.isArray(corps?.fermes) ? corps.fermes : []).map(String).filter(estJour))].sort().slice(0, 100);
  return { reglages: { actif, duree, places, semaine, fermes } };
}

export async function lireReglages(proId, transaction) {
  await preparer();
  const [r] = await sequelize.query('SELECT actif, duree, places, semaine, fermes FROM pro_creneaux WHERE pro_account_id = :id',
    { replacements: { id: proId }, type: SELECT, transaction });
  return r || null;
}

export async function enregistrerReglages(proId, { actif, duree, places, semaine, fermes }) {
  await preparer();
  await sequelize.query(
    `INSERT INTO pro_creneaux (pro_account_id, actif, duree, places, semaine, fermes)
     VALUES (:id, :actif, :duree, :places, CAST(:semaine AS JSONB), CAST(:fermes AS JSONB))
     ON CONFLICT (pro_account_id) DO UPDATE SET actif = EXCLUDED.actif, duree = EXCLUDED.duree, places = EXCLUDED.places,
       semaine = EXCLUDED.semaine, fermes = EXCLUDED.fermes, updated_at = NOW()`,
    { replacements: { id: proId, actif, duree, places, semaine: JSON.stringify(semaine), fermes: JSON.stringify(fermes) } });
}

// Rendez-vous que le pro écrit lui-même dans sa gestion : ils occupent aussi ses heures
const AGENDAS = {
  clinic: { table: 'clinic_appointments_mgmt', jour: 'date_rdv', heure: 'heure', finis: ['cancelled'] },
  beauty: { table: 'beauty_bookings', jour: 'date_rdv', heure: 'heure_rdv', finis: ['annule'] },
  lawyer: { table: 'juridique_bookings', jour: 'date_rdv', heure: 'heure_rdv', finis: ['annule'] },
  artisan: { table: 'artisan_interventions', jour: 'date_debut::date', heure: "NULLIF(TO_CHAR(date_debut, 'HH24:MI'), '00:00')", finis: ['annulee'] },
};
AGENDAS.health_worker = AGENDAS.clinic;
AGENDAS.legal_advisor = AGENDAS.lawyer;

/** Heures déjà prises entre deux jours : Map jour → [minutes de début]. */
async function heuresPrises(compte, du, au, transaction) {
  const options = (replacements) => ({ replacements, type: SELECT, transaction });
  const lignes = await sequelize.query(
    `SELECT appointment_date::text AS jour, appointment_time AS heure FROM appointments
      WHERE professional_account_id = :id AND status = 'accepted' AND appointment_date BETWEEN :du AND :au`, options({ id: compte.id, du, au }));
  const agenda = compte.tenant_code && AGENDAS[compte.type];
  if (agenda) {
    const [{ la, liens }] = await sequelize.query("SELECT to_regclass(:t) IS NOT NULL AS la, to_regclass('gestion_liens') IS NOT NULL AS liens", options({ t: agenda.table }));
    // Un rendez-vous de Moftal recopié dans la gestion est déjà compté au-dessus
    if (la) lignes.push(...await sequelize.query(
      `SELECT (${agenda.jour})::text AS jour, ${agenda.heure} AS heure FROM ${agenda.table} g
        WHERE g.tenant_code = :code AND ${agenda.jour} BETWEEN :du AND :au AND COALESCE(g.statut, '') NOT IN (:finis)
          ${liens ? "AND NOT EXISTS (SELECT 1 FROM gestion_liens l WHERE l.source = 'rendez_vous' AND l.cible_table = :t AND l.cible_id = g.id)" : ''}`,
      options({ code: compte.tenant_code, du, au, finis: agenda.finis, t: agenda.table })));
  }
  const prises = new Map();
  for (const l of lignes) {
    const m = enMinutes(l.heure);
    if (m !== null) prises.set(l.jour, [...(prises.get(l.jour) || []), m]);
  }
  return prises;
}

/** Les heures libres d'un jour, d'après les réglages et les heures déjà prises. */
export function heuresLibres(reglages, jour, prises = [], maintenant = Date.now()) {
  if (reglages.fermes.includes(jour)) return [];
  const minuit = Date.parse(`${jour}T00:00:00Z`);
  const libres = [];
  for (const [a, b] of reglages.semaine[new Date(minuit).getUTCDay()] || []) {
    for (let m = enMinutes(a); m + reglages.duree <= enMinutes(b); m += reglages.duree) {
      if (minuit + m * 60000 < maintenant + DELAI_MINUTES * 60000) continue;
      if (prises.filter((p) => p < m + reglages.duree && p + reglages.duree > m).length < reglages.places) libres.push(enHeure(m));
    }
  }
  return libres;
}

/** Les 30 prochains jours qui ont encore une heure libre : [{ jour, heures }]. */
export async function joursLibres(compte, reglages, maintenant = Date.now()) {
  const jours = Array.from({ length: JOURS_OUVERTS }, (_, i) => enJour(maintenant + i * JOUR_MS));
  const prises = await heuresPrises(compte, jours[0], jours.at(-1));
  return jours.map((jour) => ({ jour, heures: heuresLibres(reglages, jour, prises.get(jour), maintenant) })).filter((j) => j.heures.length);
}

/** Cette heure est-elle encore libre ? À appeler dans `unParUn`. */
export async function estLibre(compte, reglages, jour, heure, transaction) {
  if (!estJour(jour) || Date.parse(jour) > Date.now() + JOURS_OUVERTS * JOUR_MS) return false;
  const prises = await heuresPrises(compte, jour, jour, transaction);
  return heuresLibres(reglages, jour, prises.get(jour)).includes(heure);
}

/** Un seul rendez-vous à la fois pour ce pro : deux clients ne prennent jamais la même heure. */
export const unParUn = (proId, faire) => sequelize.transaction(async (t) => {
  await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:cle))', { replacements: { cle: `rdv:${proId}` }, transaction: t });
  return faire(t);
});
