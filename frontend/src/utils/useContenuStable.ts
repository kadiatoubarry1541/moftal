import { useState } from "react";

/** Garde le même objet tant que son contenu ne change pas : une réponse du serveur
 *  identique à la précédente ne relance pas tous les chargements qui en dépendent. */
export function useContenuStable<T>(valeur: T): T {
  const [garde, setGarde] = useState(valeur);
  if (garde === valeur || JSON.stringify(garde) === JSON.stringify(valeur)) return garde;
  setGarde(valeur);
  return valeur;
}
