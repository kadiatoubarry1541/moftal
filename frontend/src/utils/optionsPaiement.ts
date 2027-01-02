import { useEffect, useState } from "react";
import { config } from "../config/api";

const API = `${config.API_BASE_URL}/paiement-pro`;

type Genre = "commande" | "service" | null;
export interface RegleLivraison { prix: number; offerteDes: number; minimum: number }
export interface OptionsPaiement { genre: Genre; livraison: RegleLivraison }
/** Livraison offerte ? Même règle que le serveur : assez de produits, et le montant minimum fixé par l'admin. */
export const livraisonOfferte = (r: RegleLivraison, produits: number, total: number) => produits >= r.offerteDes && total >= (r.minimum || 0);

let regle: Promise<RegleLivraison | null> | null = null;
/** Règle de livraison en cours, hors d'un établissement précis ; null tant qu'elle n'est pas connue. */
export function useRegleLivraison(): RegleLivraison | null {
  const [r, setR] = useState<RegleLivraison | null>(null);
  useEffect(() => {
    let fini = false;
    regle ||= fetch(`${API}/regles/livraison`).then(x => x.json()).then(d => (d.livraison as RegleLivraison) || null).catch((): null => { regle = null; return null; });
    regle.then(x => { if (!fini) setR(x); });
    return () => { fini = true; };
  }, []);
  return r;
}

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
