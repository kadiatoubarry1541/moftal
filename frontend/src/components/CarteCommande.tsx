import type { ReactNode } from "react";
import { useTraduction } from "../i18n/traduction";
import { STATUTS, gnf, quand, type CommandePayee } from "../utils/commandesMoftal";

/** Une commande ou un paiement : même présentation pour le client, le pro et l'administration. */
export default function CarteCommande({ c, titre, children }: { c: CommandePayee; titre?: string | null; children?: ReactNode }) {
  const { tr } = useTraduction();
  const s = c.genre === "service" ? { texte: "Payé", fond: "#dcfce7", couleur: "#166534" } : STATUTS[c.statut];
  return (
    <div style={{ background: "white", color: "#0f172a", border: "1px solid #e2e8f0", borderRadius: 14, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <b>{titre || tr("Commande {n}", { n: c.numero })}</b><b style={{ whiteSpace: "nowrap" }}>{gnf(c.montant)}</b>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "6px 0", fontSize: 12, color: "#475569", flexWrap: "wrap" }}>
        <span>{c.numero} · {quand(c.paye_le)}</span>
        <span style={{ background: s.fond, color: s.couleur, borderRadius: 20, padding: "3px 10px", fontWeight: 700 }}>{tr(s.texte)}</span>
      </div>
      <div style={{ fontSize: 14, color: "#334155", overflowWrap: "anywhere", display: "grid", gap: 3 }}>
        {c.articles.map((a, i) => <div key={i}>{a.quantite} × {a.nom}{!!a.manque && <b style={{ color: "#b91c1c" }}> — ⚠️ {tr("il en manque {n} en stock", { n: a.manque })}</b>}</div>)}
        {!!c.frais_livraison && <div>🛵 {tr("Livraison : {prix}", { prix: gnf(c.frais_livraison) })}</div>}
        {c.motif && <div>{c.motif}</div>}
        {c.raison && <div style={{ color: "#991b1b" }}>{c.raison}</div>}
        {c.probleme && <div style={{ color: "#9a3412", fontWeight: 700 }}>⚠️ {c.probleme}</div>}
        {children}
      </div>
    </div>
  );
}
