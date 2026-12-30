// Même règle que le serveur (backend/src/utils/motDePasse.js), dite avant l'envoi.
// Le serveur vérifie en plus que ce n'est ni le téléphone, ni l'e-mail, ni le nom.
export const LONGUEUR_MIN = 8;

const COURANTS = new Set(["motdepasse", "password", "passe", "azerty", "azertyuiop", "qwerty", "qwertyuiop", "admin",
  "administrateur", "moftal", "guinee", "guinea", "conakry", "bonjour", "bienvenue", "welcome", "iloveyou", "jetaime",
  "soleil", "football", "famille", "maman", "papa", "bismillah", "abc", "abcd", "abcdef", "abcdefgh", "test", "user", "secret"]);
const SUITES = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz", "azertyuiopqsdfghjklmwxcvbn", "qwertyuiopasdfghjklzxcvbnm"];

/** Raison du refus (texte français, à traduire avec tr / trHors), ou null. */
export function refusMotDePasse(motDePasse: string): string | null {
  if (motDePasse.length < LONGUEUR_MIN) return "Le mot de passe doit contenir au moins 8 caractères.";
  const brut = motDePasse.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const m = brut.replace(/[^a-z0-9]/g, "");
  if (new Set(brut).size < 4 || (m && SUITES.some((s) => s.includes(m))) || COURANTS.has(m.replace(/^\d+|\d+$/g, ""))) {
    return "Ce mot de passe est trop facile à deviner. Choisissez-en un autre.";
  }
  return null;
}
