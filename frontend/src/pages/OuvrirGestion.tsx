import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";
import { cheminConnexion } from "../utils/connexionRetour";
import BoutonRetour from "../components/BoutonRetour";

function Message({ icone, texte }: { icone: string; texte: string }) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  return (
    <div style={{ position: "relative", minHeight: "70vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ maxWidth: 400 }}>
        <div style={{ fontSize: 52, marginBottom: 12 }}>{icone}</div>
        <p style={{ fontSize: 16, fontWeight: 700, margin: "0 0 20px" }}>{texte}</p>
        <button onClick={() => navigate("/")} style={{ padding: "12px 24px", background: "#1a8f1a", color: "white", border: "none", borderRadius: 10, fontWeight: 700, cursor: "pointer" }}>{tr("Retour à l'accueil")}</button>
      </div>
    </div>
  );
}

/** Lien public d'un établissement qui n'existe pas (ou connexion coupée) */
export function LienIntrouvable() {
  const { tr } = useTraduction();
  return <Message icone="🔎" texte={tr("Cette page n'a pas pu s'ouvrir. Vérifiez le lien et votre connexion internet.")} />;
}

// Lien privé d'une gestion (/gestion/<secteur>/<nom>/<numéro>-<clé>) : il faut être
// connecté, et le serveur vérifie que ce compte travaille dans cet établissement.
export default function OuvrirGestion() {
  const { secteur = "", nom = "", jeton = "" } = useParams();
  const { tr } = useTraduction();
  const [erreur, setErreur] = useState("");
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) { window.location.replace(cheminConnexion()); return; }
    let fini = false;
    fetch(`${config.API_BASE_URL}/liens/gestion/${[secteur, nom, jeton].map(encodeURIComponent).join("/")}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => {
        if (r.status === 401) { window.location.replace(cheminConnexion()); return; }
        const d = await r.json();
        if (fini) return;
        // Vrai chargement de page : l'application installable prend le nom et le logo de l'établissement
        if (d.success) window.location.replace(d.chemin + window.location.search);
        else setErreur(d.message || "Ce lien n'est pas valable pour votre compte.");
      })
      .catch(() => { if (!fini) setErreur("Erreur de connexion. Réessayez."); });
    return () => { fini = true; };
  }, [secteur, nom, jeton]);
  return <Message icone={erreur ? "🔒" : "⏳"} texte={erreur ? tr(erreur) : tr("Chargement…")} />;
}
