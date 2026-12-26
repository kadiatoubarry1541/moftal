// Mesure d'audience de Moftal : combien de pages vues et de visiteurs par jour.
// Aucune personne n'est suivie : ni compte, ni adresse, ni appareil — seulement des
// totaux. Comptés en mémoire puis enregistrés en base toutes les 10 minutes (et à
// l'arrêt du serveur), pour ne pas écrire dans la base à chaque page.
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

export const TOUT = '*'; // ligne du total du jour
const PAGES_MAX = 400;   // adresses inventées : jamais des milliers de lignes
let compteurs = new Map();

// Rubriques dont la 2e partie de l'adresse est une page, pas un code d'établissement
const AVEC_SOUS_PAGE = new Set(['famille', 'echange', 'activite', 'recit', 'moi', 'paiement']);

/** « /clinique/CLIN-GN-123?x=1 » → « /clinique/… » : jamais de code ni de NuméroH. */
export function pageGenerale(chemin) {
  const parties = String(chemin || '').split(/[?#]/)[0].split('/').filter(Boolean);
  if (!parties.length) return '/';
  const simple = /^[a-z][a-z0-9-]{0,34}$/;
  if (!simple.test(parties[0])) return null;
  if (parties.length === 1) return `/${parties[0]}`;
  return AVEC_SOUS_PAGE.has(parties[0]) && simple.test(parties[1]) ? `/${parties[0]}/${parties[1]}` : `/${parties[0]}/…`;
}

export function compterVue(chemin, nouveauVisiteur = false) {
  const page = pageGenerale(chemin);
  if (!page) return false;
  const jour = new Date().toISOString().slice(0, 10); // heure de Conakry = UTC
  const ajouter = (p, visiteur) => {
    const cle = `${jour}|${p}`;
    if (!compteurs.has(cle) && p !== TOUT && compteurs.size >= PAGES_MAX) return;
    const c = compteurs.get(cle) || { jour, page: p, vues: 0, visiteurs: 0 };
    c.vues += 1;
    if (visiteur) c.visiteurs += 1;
    compteurs.set(cle, c);
  };
  ajouter(TOUT, nouveauVisiteur);
  ajouter(page, false);
  return true;
}

export async function enregistrerAudience() {
  if (!compteurs.size) return 0;
  const lot = [...compteurs.values()];
  compteurs = new Map();
  try {
    await sequelize.query(
      `INSERT INTO audience_jours (jour, page, vues, visiteurs)
       VALUES ${lot.map(() => '(?, ?, ?, ?)').join(', ')}
       ON CONFLICT (jour, page) DO UPDATE SET
         vues = audience_jours.vues + EXCLUDED.vues,
         visiteurs = audience_jours.visiteurs + EXCLUDED.visiteurs`,
      { replacements: lot.flatMap((c) => [c.jour, c.page, c.vues, c.visiteurs]) }
    );
    return lot.length;
  } catch (e) {
    // Base injoignable : les totaux sont gardés pour le prochain essai
    for (const c of lot) {
      const cle = `${c.jour}|${c.page}`;
      const actuel = compteurs.get(cle);
      if (actuel) { actuel.vues += c.vues; actuel.visiteurs += c.visiteurs; } else compteurs.set(cle, c);
    }
    throw e;
  }
}

export function demarrerAudience() {
  setInterval(() => enregistrerAudience().catch((e) => console.warn('Audience :', e.message)), 10 * 60 * 1000).unref();
}

// Événements importants : déjà en base, comptés à la lecture (rien à enregistrer en plus)
const EVENEMENTS = {
  inscriptions: 'SELECT created_at FROM users',
  etablissements: 'SELECT created_at FROM professional_accounts',
  rendezVous: 'SELECT created_at FROM appointments',
  commandes: 'SELECT created_at FROM orders',
  paiements: "SELECT created_at FROM payments WHERE status = 'completed'",
};

export async function lireAudience(jours) {
  await enregistrerAudience().catch(() => {});
  const lire = (sql) => sequelize.query(sql, { replacements: { jours, tout: TOUT }, type: QueryTypes.SELECT });
  const depuis = 'CURRENT_DATE - (:jours::int - 1)';
  const parJour = await lire(
    `SELECT to_char(d, 'YYYY-MM-DD') AS jour, COALESCE(a.vues, 0) AS vues, COALESCE(a.visiteurs, 0) AS visiteurs
       FROM generate_series(${depuis}, CURRENT_DATE, INTERVAL '1 day') d
       LEFT JOIN audience_jours a ON a.jour = d::date AND a.page = :tout ORDER BY 1`);
  const pages = await lire(
    `SELECT page, SUM(vues)::int AS vues FROM audience_jours
      WHERE jour >= ${depuis} AND page <> :tout GROUP BY page ORDER BY vues DESC, page LIMIT 15`);
  const evenements = {};
  for (const [nom, source] of Object.entries(EVENEMENTS)) {
    // Table illisible : « indisponible » (null), jamais un faux zéro
    evenements[nom] = await lire(`SELECT COUNT(*)::int AS n FROM (${source}) s WHERE created_at >= ${depuis}`)
      .then(([l]) => l.n).catch(() => null);
  }
  return { jours, parJour, pages, evenements };
}
