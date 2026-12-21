// Outils de travail partagés dans les groupes d'activité, réunis en une seule liste.
const memeMetier = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Métier d'un groupe. Anciens groupes : activity = « Activité1 », le métier est dans le nom. */
export const metierDuGroupe = (groupe) =>
  (/^activité\s?[123]$/i.test(groupe?.activity || '') ? groupe.name : groupe?.activity) || '';

/** « Nom — Description — https://… » (ou l'ancien « https://… — Description ») → champs séparés. */
export function lireOutil(contenu) {
  const texte = String(contenu || '');
  const lien = texte.match(/https?:\/\/\S+/i)?.[0] || null;
  const morceaux = (lien ? texte.replace(lien, '') : texte).split(' — ').map((m) => m.trim()).filter(Boolean);
  if (lien && /^https?:/i.test(texte.trim())) {
    // Ancien format : pas de nom, seulement le lien
    let hote = lien;
    try { hote = new URL(lien).hostname.replace(/^www\./, ''); } catch { /* lien gardé tel quel */ }
    return { nom: hote, description: morceaux.join(' — ').replace(/^—\s*/, ''), lien };
  }
  return { nom: morceaux[0]?.replace(/\s*—$/, '') || lien || '', description: morceaux.slice(1).join(' — ').replace(/\s*—$/, ''), lien };
}

/** D'abord les outils des métiers de la personne (dans l'ordre de son profil), puis tous les autres. */
export function trierOutils(outils, mesMetiers) {
  const rang = (o) => {
    const i = mesMetiers.findIndex((m) => memeMetier(m, o.metier));
    return i === -1 ? mesMetiers.length : i;
  };
  return outils
    .map((o) => ({ ...o, monMetier: rang(o) < mesMetiers.length }))
    .sort((a, b) => rang(a) - rang(b) || new Date(b.createdAt) - new Date(a.createdAt));
}
