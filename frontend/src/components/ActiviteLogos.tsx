import { useEffect, useState } from "react";
import { config } from "../config/api";
import LogoEtablissement from "./LogoEtablissement";

interface Etab { cle: string; logo?: string | null; nom?: string | null; type?: string | null }

// Les logos des établissements de la personne, pour le bouton « Activité » de la
// carte de profil : ses comptes pro approuvés et les établissements où elle travaille.
// Rien à montrer (aucune activité) : le bouton garde juste son nom.
export default function ActiviteLogos() {
  const [etabs, setEtabs] = useState<Etab[]>([]);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const entetes = { Authorization: `Bearer ${token}` };
    const api = config.API_BASE_URL;
    let fini = false;
    type Reponse = {
      accounts?: { id: number | string; status?: string; tenant_code?: string | null; photo?: string | null; name?: string; type?: string }[];
      etablissements?: { tenant_code: string; logo_url?: string | null; name?: string; type?: string }[];
    } | null;
    const lire = (url: string): Promise<Reponse> =>
      fetch(url, { headers: entetes }).then((r): Promise<Reponse> | null => (r.ok ? r.json() as Promise<Reponse> : null)).catch((): Reponse => null);
    Promise.all([
      lire(`${api}/professionals/my-accounts`),
      lire(`${api}/professionals/mes-acces-employe`),
    ]).then(([comptes, employe]) => {
      if (fini) return;
      const liste: Etab[] = [];
      const vus = new Set<string>();
      const ajouter = (e: Etab) => { if (!vus.has(e.cle)) { vus.add(e.cle); liste.push(e); } };
      for (const a of comptes?.accounts || []) {
        if (a?.status !== "approved") continue;
        ajouter({ cle: a.tenant_code || `pro-${a.id}`, logo: a.photo, nom: a.name, type: a.type });
      }
      for (const t of employe?.etablissements || []) {
        ajouter({ cle: t.tenant_code, logo: t.logo_url, nom: t.name, type: t.type });
      }
      setEtabs(liste);
    });
    return () => { fini = true; };
  }, []);

  if (etabs.length === 0) return null;
  const montres = etabs.slice(0, 2);
  const reste = etabs.length - montres.length;
  return (
    <span className="inline-flex items-center gap-0.5 mr-0.5 min-w-0 overflow-hidden" aria-hidden="true">
      {montres.map(e => (
        <span key={e.cle} title={e.nom || undefined} className="w-4 h-4 rounded-[4px] overflow-hidden border border-gray-200 bg-white block flex-shrink-0">
          <LogoEtablissement src={e.logo} name={e.nom} type={e.type} fontSize={9} radius={4} />
        </span>
      ))}
      {reste > 0 && <span className="text-[9px] font-bold text-gray-500">+{reste}</span>}
    </span>
  );
}
