import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

// « Prendre rendez-vous » en haut du site d'un établissement. Le serveur ne donne
// un compte que pour les secteurs à rendez-vous ; une boutique ou un restaurant
// travaille par commande : aucun bouton.
export default function BoutonRendezVous({ tenantCode }: { tenantCode: string }) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const [compteId, setCompteId] = useState<string | null>(null);
  useEffect(() => {
    setCompteId(null);
    if (!tenantCode) return;
    let fini = false;
    fetch(`${config.API_BASE_URL}/liens/rendez-vous/${encodeURIComponent(tenantCode)}`)
      .then(r => r.json())
      .then(d => { if (!fini && d.success) setCompteId(d.compteId); })
      .catch(() => { /* sans réseau : pas de bouton */ });
    return () => { fini = true; };
  }, [tenantCode]);
  if (!compteId) return null;
  const page = `/rendez-vous/${compteId}`;
  return (
    <button type="button"
      onClick={() => navigate(localStorage.getItem("token") ? page : `/login?redirect=${encodeURIComponent(page)}`)}
      style={{ background: "#1a8f1a", color: "white", border: "none", borderRadius: 10, padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
      📅 {tr("Prendre rendez-vous")}
    </button>
  );
}
