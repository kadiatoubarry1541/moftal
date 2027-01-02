import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import InvitationConnexion from "../components/InvitationConnexion";
import BoutonRetour from "../components/BoutonRetour";
import VideoConfirmation from "../components/VideoConfirmation";
import { DonnerAvis } from "../components/AvisVerifies";
import { useMesAvis } from "../utils/mesAvis";
import CarteCommande from "../components/CarteCommande";
import { appelCommandes, type CommandePayee } from "../utils/commandesMoftal";

/** Ce que la personne a payé à des établissements : suivi de la commande et code de remise. */
export default function MesAchats() {
  const { tr } = useTraduction();
  const [achats, setAchats] = useState<CommandePayee[] | null>(null);
  const mesAvis = useMesAvis();
  const [erreur, setErreur] = useState("");
  const charger = useCallback(() => appelCommandes("moi/achats").then(d => setAchats(d.achats)).catch((e: Error) => setErreur(e.message)), []);
  const connecte = !!localStorage.getItem("token");
  useEffect(() => { if (connecte) charger(); }, [charger, connecte]);
  const [aConfirmer, setAConfirmer] = useState<CommandePayee | null>(null);
  const signaler = async (id: string) => {
    const texte = window.prompt(tr("Qu'est-ce qui ne va pas avec cette commande ?"));
    if (!texte?.trim()) return;
    setErreur("");
    try { await appelCommandes(`moi/achats/${id}/probleme`, { texte }); await charger(); } catch (e) { setErreur((e as Error).message); }
  };
  return (
    <div className="max-w-2xl mx-auto px-4 py-5">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 mb-4 text-gray-900 dark:text-white">🛍️ {tr("Mes achats")}</h1>
      {erreur && <p role="alert" className="text-sm font-semibold text-red-600 mb-3">{tr(erreur)}</p>}
      {!connecte && <InvitationConnexion />}
      {connecte && !achats && !erreur && <p className="text-sm text-gray-500">{tr("Chargement…")}</p>}
      {achats?.length === 0 && <p className="text-sm text-gray-500">{tr("Vous n'avez encore rien acheté sur Moftal.")}</p>}
      <div className="grid gap-3">
        {(achats || []).map(a => (
          <CarteCommande key={a.id} c={a} titre={a.etablissement}>
            {a.code && (
              <div style={{ background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 12, padding: 12, marginTop: 6, textAlign: "center" }}>
                <div style={{ fontSize: 12, color: "#166534" }}>{tr("Votre code — donnez-le seulement quand vous avez la commande en main")}</div>
                <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 6, color: "#14532d" }}>{a.code}</div>
              </div>
            )}
            {a.genre === "commande" && ["paye", "prete", "recuperee", "livree"].includes(a.statut) && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                {(a.mode_service !== "livraison" || ["recuperee", "livree"].includes(a.statut)) && <button onClick={() => setAConfirmer(a)} style={{ flex: "2 1 190px", padding: 12, borderRadius: 10, border: "1.5px solid #166534", background: a.statut === "livree" ? "#166534" : "white", color: a.statut === "livree" ? "white" : "#166534", fontWeight: 700, cursor: "pointer" }}>🎥 {tr("J'ai reçu : confirmer")}</button>}
                <button onClick={() => signaler(a.id)} style={{ flex: "1 1 120px", padding: 12, borderRadius: 10, border: "1px solid #cbd5e1", background: "white", color: "#475569", fontWeight: 700, cursor: "pointer" }}>{tr("Un problème ?")}</button>
              </div>
            )}
            {a.genre === "commande" && a.statut === "validee" && <DonnerAvis source="achat" sourceId={a.id} mes={mesAvis} />}
          </CarteCommande>
        ))}
      </div>
      {aConfirmer && <VideoConfirmation commande={aConfirmer} onFermer={() => setAConfirmer(null)} onConfirme={() => { setAConfirmer(null); charger(); }} />}
    </div>
  );
}
