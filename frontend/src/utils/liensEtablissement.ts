import { useEffect, useState } from "react";
import type { Location } from "react-router-dom";
import { config } from "../config/api";

// Lien public d'un établissement : /<secteur>/<nom>, ex. /clinique/cliniqueespoir.
// Mots des secteurs : les mêmes que backend/src/utils/liensEtablissement.js.
const MOTS = new Set([
  "clinique", "medecin", "ecole", "madrasa", "mosquee", "imam", "association", "ong", "entreprise", "scientifique",
  "journaliste", "securite", "immobilier", "mairie", "beaute", "artisan", "avocat", "juriste", "commerce",
  "fournisseur", "vendeur", "producteur", "restaurant", "transport",
]);

/** Partie « secteur/nom » d'un lien court ; null pour toute autre page (les anciens codes sont en MAJUSCULES). */
export function lireLienSite(pathname: string): string | null {
  const m = /^\/([a-z]+)\/([a-z0-9]+(?:-[0-9]+)?)\/?$/.exec(pathname);
  return m && MOTS.has(m[1]) ? `${m[1]}/${m[2]}` : null;
}

type Resultat = { lien: string; chemin: string | null };

export function useLienSite(adresse: Location): { location: Location; etat: "pret" | "chargement" | "introuvable" } {
  const lien = lireLienSite(adresse.pathname);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  useEffect(() => {
    if (!lien) return;
    let fini = false;
    fetch(`${config.API_BASE_URL}/liens/site/${lien}`)
      .then(r => r.json())
      .then(d => { if (!fini) setResultat({ lien, chemin: d.success ? d.chemin : null }); })
      .catch(() => { if (!fini) setResultat({ lien, chemin: null }); });
    return () => { fini = true; };
  }, [lien]);
  if (!lien) return { location: adresse, etat: "pret" };
  if (resultat?.lien !== lien) return { location: adresse, etat: "chargement" };
  if (!resultat.chemin) return { location: adresse, etat: "introuvable" };
  return { location: { ...adresse, pathname: resultat.chemin }, etat: "pret" };
}
