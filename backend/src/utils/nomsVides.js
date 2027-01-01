/**
 * Gestions internes : un nom ou un titre fait seulement d'espaces créait une
 * fiche sans nom, impossible à retrouver dans les listes. À l'ajout, il est
 * traité comme un champ absent : la route refuse et dit quoi remplir.
 */
export function nomsVides(req, _res, next) {
  const corps = req.body;
  if (req.method === 'POST' && corps && typeof corps === 'object' && !Array.isArray(corps)) {
    for (const champ of ['nom', 'titre']) {
      if (typeof corps[champ] !== 'string') continue;
      corps[champ] = corps[champ].trim();
      if (!corps[champ]) delete corps[champ];
    }
  }
  next();
}
