import { useEffect, useState } from "react";
import { config } from "../config/api";

export interface LogoPersonne { id: number; icon: string; name: string; color: string }

// Une liste de 50 personnes = une seule demande au serveur (et rien n'est
// redemandé pendant 5 minutes) : les écrans restent rapides.
const DUREE = 5 * 60 * 1000;
const PAR_DEMANDE = 40;
const cache = new Map<string, { logos: Promise<LogoPersonne[]>; le: number }>();
let attente: { numeroH: string; donner: (l: LogoPersonne[]) => void }[] = [];

async function envoyer() {
  const lot = attente;
  attente = [];
  for (let i = 0; i < lot.length; i += PAR_DEMANDE) {
    const groupe = lot.slice(i, i + PAR_DEMANDE);
    try {
      const params = new URLSearchParams(groupe.map(p => ["n", p.numeroH]));
      const res = await fetch(`${config.API_BASE_URL}/logos/personnes?${params}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
      });
      const data = await res.json();
      if (!data.success) throw new Error();
      groupe.forEach(p => p.donner(data.logos[p.numeroH] || []));
    } catch {
      // Décoration seulement : rien à afficher, on redemandera la prochaine fois
      groupe.forEach(p => { cache.delete(p.numeroH); p.donner([]); });
    }
  }
}

function logosDe(numeroH: string) {
  const connu = cache.get(numeroH);
  if (connu && Date.now() - connu.le < DUREE) return connu.logos;
  const logos = new Promise<LogoPersonne[]>(donner => {
    if (attente.length === 0) setTimeout(() => void envoyer(), 30);
    attente.push({ numeroH, donner });
  });
  cache.set(numeroH, { logos, le: Date.now() });
  return logos;
}

/** Logos donnés par l'admin (3 au maximum), en petit à côté du nom d'une personne.
 *  Rien ne s'affiche si elle n'en a pas. `logos` : déjà fournis par la page. */
export default function LogosPersonne({ numeroH, logos: fournis, className = "" }: {
  numeroH?: string | null; logos?: LogoPersonne[]; className?: string;
}) {
  const [recus, setRecus] = useState<LogoPersonne[]>([]);
  useEffect(() => {
    if (fournis || !numeroH) return;
    let actif = true;
    void logosDe(numeroH).then(l => { if (actif) setRecus(l); });
    return () => { actif = false; };
  }, [numeroH, fournis]);

  const logos = fournis || recus;
  if (logos.length === 0) return null;
  return (
    <span className={`inline-flex items-center gap-0.5 flex-shrink-0 align-middle ${className}`}>
      {logos.slice(0, 3).map(l => (
        <span key={l.id} role="img" title={l.name} aria-label={l.name}
          className="w-[18px] h-[18px] inline-flex items-center justify-center rounded-full bg-white text-[11px] leading-none"
          style={{ border: `1px solid ${l.color}` }}>
          {l.icon}
        </span>
      ))}
    </span>
  );
}
