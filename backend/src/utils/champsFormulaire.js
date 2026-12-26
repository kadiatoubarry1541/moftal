// Contrôles des formulaires publics : réponse vide, fausse ou trop longue.
/** Texte court : jamais un objet ni un tableau, espaces retirés, longueur limitée. */
export const texteCourt = (v, max) => (['string', 'number'].includes(typeof v) ? String(v).trim().slice(0, max) : '');

/** Numéro de téléphone plausible : 8 à 15 chiffres, sans lettres. */
export const telephoneValide = (v) => /^[+\d\s().-]+$/.test(v) && /^\d{8,15}$/.test(v.replace(/\D/g, ''));

/** Date AAAA-MM-JJ qui existe vraiment (le 31 février est refusé). */
export function dateValide(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
