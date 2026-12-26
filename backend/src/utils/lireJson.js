/**
 * Champ envoyé en JSON (formulaire) ou déjà en objet / liste. Un texte simple
 * (« Mathématiques, Physique ») devient une liste quand une liste est attendue ;
 * toute autre valeur illisible laisse la valeur par défaut, sans panne.
 */
export function lireJson(valeur, defaut) {
  if (valeur === undefined || valeur === null || valeur === '') return defaut;
  let lu = valeur;
  if (typeof valeur === 'string') {
    try { lu = JSON.parse(valeur); } catch {
      return Array.isArray(defaut) ? valeur.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : defaut;
    }
  }
  return lu && typeof lu === 'object' && Array.isArray(lu) === Array.isArray(defaut) ? lu : defaut;
}
