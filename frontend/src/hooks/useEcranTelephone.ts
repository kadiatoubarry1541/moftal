import { useEffect, useState } from "react";

const REQUETE = "(max-width: 767px)";

// Dit si l'écran est celui d'un téléphone, et suit les changements : téléphone tourné,
// tablette, fenêtre réduite. `replierMenu` ferme le menu de côté quand l'écran devient
// étroit et le rouvre quand il redevient large.
export function useEcranTelephone(replierMenu?: (replie: boolean) => void) {
  const [telephone, setTelephone] = useState(() => window.matchMedia(REQUETE).matches);
  useEffect(() => {
    const media = window.matchMedia(REQUETE);
    const suivre = () => {
      setTelephone(media.matches);
      replierMenu?.(media.matches);
    };
    media.addEventListener("change", suivre);
    return () => media.removeEventListener("change", suivre);
  }, [replierMenu]);
  return telephone;
}
