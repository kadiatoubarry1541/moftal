import { useState } from "react";
import { createPortal } from "react-dom";
import ModifierFiche from "./ModifierFiche";
import { envoyerGestion } from "../utils/envoyerGestion";
import { useTraduction } from "../i18n/traduction";

// Boutons « Modifier » et « Supprimer » d'une fiche de gestion interne. Tout passe
// par le serveur ; en cas de refus, son message s'affiche et rien ne change à l'écran.
export default function ActionsFiche({ url, fiche, colonnes, choix, couleur, apres, supprimer, texteSupprimer = "Supprimer", style }: {
  /** Adresse de la fiche : …/clients/12 */
  url: string;
  fiche: object;
  /** Champs modifiables ; absent = pas de bouton « Modifier » */
  colonnes?: string[];
  /** Champs à choisir dans une liste */
  choix?: Record<string, string[]>;
  couleur: string;
  /** Recharge la liste après l'enregistrement */
  apres: () => void;
  /** Question posée avant de supprimer ; absent = pas de bouton « Supprimer » */
  supprimer?: string;
  texteSupprimer?: string;
  style?: React.CSSProperties;
}) {
  const { tr } = useTraduction();
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const effacer = async () => {
    if (!supprimer || !confirm(tr(supprimer))) return;
    setEnvoi(true);
    const ok = await envoyerGestion(url, { method: "DELETE", headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    setEnvoi(false);
    if (ok) apres();
  };

  const bouton: React.CSSProperties = { borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" };
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 6, alignItems: "center", ...style }}>
      {colonnes && (
        <button type="button" onClick={() => setOuvert(true)} style={{ ...bouton, background: "white", color: "#475569", border: "1px solid #e2e8f0" }}>✏️ {tr("Modifier")}</button>
      )}
      {supprimer && (
        <button type="button" onClick={effacer} disabled={envoi} style={{ ...bouton, background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3" }}>🗑 {tr(texteSupprimer)}</button>
      )}
      {ouvert && colonnes && createPortal(
        <ModifierFiche titre={tr("Modifier")} url={url} item={fiche} colonnes={colonnes} choix={choix} couleur={couleur}
          onSaved={apres} onClose={() => setOuvert(false)} />, document.body)}
    </span>
  );
}
