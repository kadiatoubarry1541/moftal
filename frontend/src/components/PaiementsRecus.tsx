import { useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

interface Recu {
  id: string; nom: string; telephone?: string; genre: "commande" | "service"; montant: number; motif?: string | null;
  articles: { nom: string; prix: number; quantite: number }[]; adresse?: string | null; mode_service?: string | null; paye_le: string; livre_le?: string | null; tx_ref?: string;
}

// Ce que les clients ont payé depuis le site : l'argent est déjà sur Moftal Pay.
export default function PaiementsRecus({ tenantCode, couleur }: { tenantCode: string; couleur: string }) {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<Recu[] | null>(null);
  const [erreur, setErreur] = useState("");
  const base = `${config.API_BASE_URL}/paiement-pro/${encodeURIComponent(tenantCode)}/recus`;
  const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

  useEffect(() => {
    fetch(base, { headers: entetes() }).then(r => r.json())
      .then(d => { if (d.success) setListe(d.paiements); else setErreur(d.message || "Erreur serveur"); })
      .catch(() => setErreur("Erreur de connexion. Réessayez."));
  }, [base]);

  const livrer = async (id: string) => {
    setErreur("");
    try {
      const d = await fetch(`${base}/${id}/livre`, { method: "PATCH", headers: entetes() }).then(r => r.json());
      if (d.success) setListe(l => (l || []).map(p => p.id === id ? { ...p, livre_le: d.livre_le } : p));
      else setErreur(d.message || "Erreur serveur");
    } catch { setErreur("Erreur de connexion. Réessayez."); }
  };

  return (
    <div style={{ color: "#0f172a" }}>
      <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 4 }}>💰 {tr("Paiements et commandes reçus")}</div>
      <p style={{ fontSize: 13, color: "#475569", margin: "0 0 12px" }}>{tr("L'argent est sur votre Moftal Pay. La commission de 1 % est prise seulement au retrait.")}</p>
      {erreur && <p style={{ color: "#dc2626", fontSize: 14 }}>{tr(erreur)}</p>}
      {!liste && !erreur && <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Chargement…")}</p>}
      {liste?.length === 0 && <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Aucun paiement reçu pour le moment.")}</p>}
      <div style={{ display: "grid", gap: 10 }}>
        {(liste || []).map(p => (
          <div key={p.id} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <b>{p.nom}</b><b style={{ color: couleur, whiteSpace: "nowrap" }}>{p.montant.toLocaleString("fr-FR")} GNF</b>
            </div>
            <div style={{ fontSize: 13, color: "#334155", margin: "6px 0", overflowWrap: "anywhere" }}>
              {p.articles.map((a, i) => <div key={i}>{a.quantite} × {a.nom}</div>)}
              {p.motif && <div>{p.motif}</div>}
              {p.mode_service === "livraison" && <div>📍 {tr("Livraison")} : {p.adresse}</div>}
              {p.telephone && <div>📞 <a href={`tel:${p.telephone}`} style={{ color: "#1d4ed8" }}>{p.telephone}</a></div>}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, color: "#64748b" }}>
              <span>{new Date(p.paye_le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
              {p.genre === "commande" && (p.livre_le ? <b style={{ color: "#166534" }}>✅ {tr("Remise au client")}</b>
                : <button onClick={() => livrer(p.id)} style={{ background: couleur, color: "white", border: "none", borderRadius: 8, padding: "9px 12px", fontWeight: 700, cursor: "pointer" }}>{tr("Marquer comme remise")}</button>)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
