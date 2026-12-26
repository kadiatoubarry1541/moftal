import { createHash } from 'crypto';

/**
 * Mots de passe autrefois écrits dans le code ou la documentation : l'historique
 * du dépôt étant public, tout le monde peut les lire. Personne ne peut plus les
 * choisir, et un compte administrateur qui s'en sert encore déclenche une alerte.
 * Seules des empreintes SHA-256 sont gardées ici, jamais les mots de passe.
 */
const EMPREINTES = new Set([
  'db178736cc644d82ac9a3d4d330bc97996bfffc02379ed031d10f1f9a2acd2ac',
  '68da8606d80d5198afd91a540444a57b53a1c7786a1f8ff96883333b1a874d22',
  'ac9689e2272427085e35b9d3e3e8bed88cb3434828b43b86fc0596cad4c6e270',
  'c51d9e68c7259e5e57b8899e10f1d95554e62484246bff1590d84ac846cafe52',
]);

export const estMotDePassePublie = (motDePasse) =>
  EMPREINTES.has(createHash('sha256').update(String(motDePasse || '')).digest('hex'));

export const REFUS_MOT_DE_PASSE_PUBLIE = 'Ce mot de passe est connu et trop facile à trouver : choisissez-en un autre.';
