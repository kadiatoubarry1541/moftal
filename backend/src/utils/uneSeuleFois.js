/**
 * Prépare une table (CREATE / ALTER … IF NOT EXISTS) une seule fois par
 * démarrage du serveur, et non à chaque requête : un ALTER TABLE verrouille
 * toute la table et chaque aller-retour vers la base ralentit la page.
 * En cas d'échec (base endormie…), la requête suivante réessaie.
 */
const faites = new Map();

export function uneSeuleFois(cle, preparer) {
  let promesse = faites.get(cle);
  if (!promesse) {
    promesse = Promise.resolve().then(preparer).catch((e) => { faites.delete(cle); throw e; });
    faites.set(cle, promesse);
  }
  return promesse;
}
