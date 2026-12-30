// Mot de passe choisi (inscription, première connexion, changement, oubli) :
// refusé s'il se devine en quelques essais. Un compte qui a déjà un ancien mot de
// passe continue de se connecter normalement : la règle vaut pour les nouveaux.
// Même règle, avant l'envoi : frontend/src/utils/motDePasse.ts.
export const LONGUEUR_MIN = 8;
export const MESSAGE_COURT = 'Le mot de passe doit contenir au moins 8 caractères.';
export const MESSAGE_FACILE = 'Ce mot de passe est trop facile à deviner. Choisissez-en un autre.';
export const MESSAGE_IDENTIFIANT = 'Le mot de passe ne doit pas être votre téléphone, votre e-mail ou votre nom.';

const COURANTS = new Set(['motdepasse', 'password', 'passe', 'azerty', 'azertyuiop', 'qwerty', 'qwertyuiop', 'admin',
  'administrateur', 'moftal', 'guinee', 'guinea', 'conakry', 'bonjour', 'bienvenue', 'welcome', 'iloveyou', 'jetaime',
  'soleil', 'football', 'famille', 'maman', 'papa', 'bismillah', 'abc', 'abcd', 'abcdef', 'abcdefgh', 'test', 'user', 'secret']);
const SUITES = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'azertyuiopqsdfghjklmwxcvbn', 'qwertyuiopasdfghjklzxcvbnm'];

const simple = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const lettresChiffres = (v) => simple(v).replace(/[^a-z0-9]/g, '');

/** Raison du refus (texte pour la personne), ou null si le mot de passe convient. */
export function refusMotDePasse(motDePasse, identifiants = []) {
  if (typeof motDePasse !== 'string' || motDePasse.length < LONGUEUR_MIN) return MESSAGE_COURT;
  const brut = simple(motDePasse);
  const m = lettresChiffres(motDePasse);
  if (new Set(brut).size < 4) return MESSAGE_FACILE;                         // 11111111, 12121212
  if (m && SUITES.some((s) => s.includes(m))) return MESSAGE_FACILE;         // 12345678, azertyuiop
  if (COURANTS.has(m.replace(/^\d+|\d+$/g, ''))) return MESSAGE_FACILE;      // motdepasse1, azerty123
  for (const brutId of identifiants) {
    const id = lettresChiffres(String(brutId ?? '').split('@')[0]);
    if (id.length < 3) continue;
    // Téléphone : le même écrit avec ou sans l'indicatif du pays
    if (/^\d{8,}$/.test(id) && /^\d+$/.test(m) && m.slice(-8) === id.slice(-8)) return MESSAGE_IDENTIFIANT;
    if (m === id || m.replace(/^\d+|\d+$/g, '') === id) return MESSAGE_IDENTIFIANT;
  }
  return null;
}
