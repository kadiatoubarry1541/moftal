import type { NavigateFunction } from "react-router-dom";

/** Quitter l'application d'un établissement : retour sur Moftal, même depuis son adresse « gestions. ». */
export function retourMoftal(navigate: NavigateFunction) {
  if (window.location.hostname.startsWith("gestions.")) window.location.href = "https://moftal.com/compte";
  else navigate("/compte");
}
