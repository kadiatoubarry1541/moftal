import { useEffect, useState } from "react";
import { config } from "../config/api";

/** Ce que la personne a déjà noté : « rendez_vous:… » / « commande:… ». null = pas encore connu. */
export function useMesAvis() {
  const [mes, setMes] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!localStorage.getItem("token")) return;
    fetch(`${config.API_BASE_URL}/avis/mes`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } }).then(r => r.json()).then(d => { if (d.success) setMes(d.avis || {}); }).catch(() => {});
  }, []);
  return mes;
}
