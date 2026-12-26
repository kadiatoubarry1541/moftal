// Suivi d'une requête du site : retient si la DERNIÈRE requête envoyée à la base
// a été refusée à cause des données reçues (identifiant mal écrit, champ vide…).
// Beaucoup de routes répondent « Erreur serveur » (500) sans dire pourquoi :
// erreursDonnees.js s'en sert pour répondre un refus clair (400).
import { AsyncLocalStorage } from 'node:async_hooks';

export const suiviRequete = new AsyncLocalStorage();

// 22xxx : valeur incorrecte ; 23xxx : contrainte (obligatoire, doublon, lien)
export function noterResultat(erreur) {
  const suivi = suiviRequete.getStore();
  if (!suivi) return;
  const code = String(erreur?.parent?.code || erreur?.original?.code || '');
  // 42883 « uuid = integer » : un simple nombre envoyé à la place de l'identifiant
  // 42703 « column nan » : un texte envoyé à la place d'un nombre
  const detail = erreur?.parent?.message || '';
  const mauvaisId = (code === '42883' && /uuid = (integer|bigint|numeric)/.test(detail)) || (code === '42703' && /column "nan"/i.test(detail));
  suivi.refus = /^2[23]/.test(code) || mauvaisId ? String(erreur.parent?.message || erreur.message) : null;
}

/** Champ obligatoire vide ou valeur interdite, vu par le modèle avant même la base. */
export function noterValidation(erreur) {
  const suivi = suiviRequete.getStore();
  if (suivi) suivi.refus = String(erreur?.message || 'Validation error');
}
