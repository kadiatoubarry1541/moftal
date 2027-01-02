// Tout ce qui est écrit pendant `faire` est validé ensemble, ou pas du tout :
// chaque requête envoyée à la base entre dans la même transaction, même celles
// des fonctions appelées (voir config/requetes.js).
import { AsyncLocalStorage } from 'node:async_hooks';

const enCours = new AsyncLocalStorage();

const lancer = (action) => { Promise.resolve().then(action).catch((e) => console.error('Après enregistrement :', e.message)); };

export const transactionEnCours = () => enCours.getStore()?.transaction;

export async function toutOuRien(sequelize, faire) {
  const dehors = enCours.getStore();
  if (dehors) return faire(dehors.transaction); // déjà dans une opération commune
  const apres = [];
  const resultat = await sequelize.transaction((transaction) =>
    enCours.run({ transaction, apres }, () => faire(transaction)));
  // E-mails… : seulement une fois tout enregistré, hors de la transaction
  apres.forEach(lancer);
  return resultat;
}

/** Hors de l'opération commune : création d'une table, qui ne doit pas disparaître si l'opération échoue. */
export const horsOperation = (faire) => enCours.exit(faire);

/** Fait `action` quand tout est enregistré (tout de suite s'il n'y a pas d'opération commune). */
export function apresEnregistrement(action) {
  const store = enCours.getStore();
  if (store) store.apres.push(action);
  else lancer(action);
}
