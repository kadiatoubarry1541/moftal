import { useEffect, useState } from "react";
import { config } from "../config/api";

const API = `${config.API_BASE_URL}/paiement-pro`;

type Genre = "commande" | "service" | null;
export interface OptionsPaiement { genre: Genre; livraison: { prix: number; offerteDes: number } }
const options = new Map<string, Promise<OptionsPaiement | null>>();
/** `chemin` : code de l'établissement, ou « echange/<id> » pour une publication de l'Échange. undefined = en cours. */
export function useOptionsPaiement(chemin: string): OptionsPaiement | null | undefined {
  const [o, setO] = useState<OptionsPaiement | null | undefined>(undefined);
  useEffect(() => {
    setO(undefined);
    if (!chemin) { setO(null); return; }
    let fini = false;
    let p = options.get(chemin);
    if (!p) {
      p = fetch(`${API}/${chemin}/options`).then(r => r.json()).then(d => (d.genre ? { genre: d.genre, livraison: d.livraison } as OptionsPaiement : null))
        .catch((): null => { options.delete(chemin); return null; });
      options.set(chemin, p);
    }
    p.then(x => { if (!fini) setO(x); });
    return () => { fini = true; };
  }, [chemin]);
  return o;
}
