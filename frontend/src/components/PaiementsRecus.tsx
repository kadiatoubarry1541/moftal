import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import { appelCommandes, type CommandePayee } from "../utils/commandesMoftal";
import CarteCommande from "./CarteCommande";

// Ce que les clients ont payé depuis le site. Les commandes passent par Moftal :
// le pro prépare, et l'argent arrive sur son Moftal Pay quand le client est servi.
export default function PaiementsRecus({ tenantCode, couleur }: { tenantCode: string; couleur: string }) {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<CommandePayee[] | null>(null);
  const [erreur, setErreur] = useState("");
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const base = `${encodeURIComponent(tenantCode)}/recus`;
  const charger = useCallback(() => appelCommandes(base).then(d => setListe(d.paiements)).catch((e: Error) => setErreur(e.message)), [base]);
  useEffect(() => { charger(); }, [charger]);

  const agir = async (id: string, action: string, corps: object = {}) => {
    if (envoi) return;
    setEnvoi(true); setErreur("");
    try { await appelCommandes(`${base}/${id}/${action}`, corps); await charger(); }
    catch (e) { setErreur((e as Error).message); }
    finally { setEnvoi(false); }
  };
  const refuser = (id: string) => {
    const raison = window.prompt(tr("Pourquoi ne pouvez-vous pas fournir cette commande ? Le client sera remboursé."));
    if (raison?.trim()) agir(id, "indisponible", { raison });
  };
  const bouton = { border: "none", borderRadius: 10, padding: "11px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer" } as const;

  return (
    <div style={{ color: "#0f172a" }}>
      <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 4 }}>💰 {tr("Paiements et commandes reçus")}</div>
      <p style={{ fontSize: 13, color: "#475569", margin: "0 0 12px" }}>{tr("L'argent d'une commande arrive sur votre Moftal Pay quand le client est servi. Les frais de paiement et 1 % de commission sont pris seulement au retrait.")}</p>
      {erreur && <p role="alert" style={{ color: "#dc2626", fontSize: 14, fontWeight: 600 }}>{tr(erreur)}</p>}
      {!liste && !erreur && <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Chargement…")}</p>}
      {liste?.length === 0 && <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Aucun paiement reçu pour le moment.")}</p>}
      <div style={{ display: "grid", gap: 10 }}>
        {(liste || []).map(p => {
          const livraison = p.mode_service === "livraison";
          const ouverte = p.genre === "commande" && (p.statut === "paye" || p.statut === "prete");
          return (
            <CarteCommande key={p.id} c={p} titre={p.nom}>
              {p.telephone && <div>📞 <a href={`tel:${p.telephone}`} style={{ color: "#1d4ed8" }}>{p.telephone}</a></div>}
              {ouverte && <div>{livraison ? tr("🛵 Moftal vient la chercher.") : tr("🛍️ Le client vient la prendre avec son code.")}</div>}
              {ouverte && !livraison && (
                <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                  <input value={codes[p.id] || ""} onChange={e => setCodes(c => ({ ...c, [p.id]: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                    inputMode="numeric" aria-label={tr("Code du client")} placeholder={tr("Code du client")} style={{ flex: 1, minWidth: 0, padding: 10, border: "1px solid #cbd5e1", borderRadius: 10, fontSize: 16, color: "#0f172a", background: "white" }} />
                  <button disabled={envoi || (codes[p.id] || "").length !== 6} onClick={() => agir(p.id, "remise", { code: codes[p.id] })} style={{ ...bouton, background: "#166534", color: "white", opacity: (codes[p.id] || "").length === 6 ? 1 : 0.5 }}>{tr("Remise")}</button>
                </div>
              )}
              {ouverte && (
                <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                  {p.statut === "paye" && <button disabled={envoi} onClick={() => agir(p.id, "prete")} style={{ ...bouton, flex: 1, background: couleur, color: "white" }}>{tr("Commande prête")}</button>}
                  <button disabled={envoi} onClick={() => refuser(p.id)} style={{ ...bouton, background: "#f1f5f9", color: "#334155" }}>{tr("Pas disponible")}</button>
                </div>
              )}
            </CarteCommande>
          );
        })}
      </div>
    </div>
  );
}
