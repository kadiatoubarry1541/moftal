import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

// Liens officiels de l'établissement : le site (à partager, avec son QR code) et
// la gestion (privée, cachée tant que le responsable ne demande pas à la voir).
// Toujours l'adresse de moftal.com : c'est elle qui est imprimée.
const SITE = /(^|\.)moftal\.com$/.test(window.location.hostname) ? "https://moftal.com" : window.location.origin;

function LigneLien({ lien, couleur }: { lien: string; couleur: string }) {
  const { tr } = useTraduction();
  const [copie, setCopie] = useState(false);
  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); setCopie(true); setTimeout(() => setCopie(false), 2500); }
    catch { window.prompt(tr("Copiez ce lien :"), lien); }
  };
  return (
    <>
      <div style={{ fontFamily: "monospace", fontSize: 13, wordBreak: "break-all", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", color: "#0f172a" }}>{lien}</div>
      <button onClick={copier} style={{ width: "100%", marginTop: 8, padding: 12, border: `1.5px solid ${couleur}`, background: "white", color: couleur, borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
        {copie ? tr("✅ Lien copié") : tr("📋 Copier le lien")}
      </button>
    </>
  );
}

/** QR code affiché, et affiche nette à imprimer (titre, QR code, phrase, adresse). */
export function QrATelecharger({ lien, titre, phrase, couleur, fichier, cacherLien = false }: {
  lien: string; titre: string; phrase: string; couleur: string; fichier: string; cacherLien?: boolean;
}) {
  const { tr } = useTraduction();
  const cadre = useRef<HTMLDivElement>(null);
  const telecharger = () => {
    const qr = cadre.current?.querySelector("canvas");
    if (!qr) return;
    const image = document.createElement("canvas");
    image.width = 1200; image.height = 1500;
    const c = image.getContext("2d");
    if (!c) return;
    c.fillStyle = "white"; c.fillRect(0, 0, 1200, 1500);
    c.textAlign = "center";
    const ecrire = (texte: string, y: number, taille: number, style: string) => {
      c.fillStyle = style;
      let t = taille;
      do { c.font = `700 ${t}px Arial, sans-serif`; t -= 2; } while (c.measureText(texte).width > 1100 && t > 20);
      c.fillText(texte, 600, y);
    };
    ecrire(titre, 150, 76, "#0f172a");
    c.imageSmoothingEnabled = false;
    c.drawImage(qr, 150, 230, 900, 900);
    ecrire(phrase, 1250, 50, couleur);
    if (!cacherLien) ecrire(lien.replace(/^https?:\/\//, ""), 1350, 42, "#334155");
    const a = document.createElement("a");
    a.href = image.toDataURL("image/png");
    a.download = `${fichier}.png`;
    a.click();
  };
  return (
    <>
      <div ref={cadre} style={{ padding: "16px 0 12px" }}>
        <QRCodeCanvas value={lien} size={900} level="M" marginSize={4} style={{ width: 200, height: 200, display: "block", margin: "0 auto" }} />
      </div>
      <button onClick={telecharger} style={{ width: "100%", padding: 13, background: couleur, color: "white", border: "none", borderRadius: 10, fontWeight: 800, fontSize: 14, cursor: "pointer" }}>
        {tr("⬇️ Télécharger le QR code à imprimer")}
      </button>
    </>
  );
}

/** QR code général de Moftal (page d'accueil) : espace admin → Outils. */
export function QrMoftal() {
  const { tr } = useTraduction();
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5" style={{ maxWidth: 360 }}>
      <div className="font-semibold text-gray-900">{tr("QR code de Moftal")}</div>
      <div className="text-xs text-gray-600">{tr("À afficher partout : il ouvre la page d'accueil de Moftal.")}</div>
      <QrATelecharger lien="https://moftal.com" titre="Moftal" phrase={tr("Scannez pour ouvrir Moftal")} couleur="#1a8f1a" fichier="qr-code-moftal" />
    </div>
  );
}

export default function LiensEtablissement({ tenantCode, couleur }: { tenantCode: string; couleur: string }) {
  const { tr } = useTraduction();
  const [liens, setLiens] = useState<{ nom: string; vitrine: string; gestion: string | null } | null>(null);
  const [erreur, setErreur] = useState("");
  const [voirPrive, setVoirPrive] = useState(false);

  useEffect(() => {
    fetch(`${config.API_BASE_URL}/liens/etablissement/${encodeURIComponent(tenantCode)}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setLiens(d); else setErreur(d.message || "Erreur serveur"); })
      .catch(() => setErreur("Erreur de connexion. Réessayez."));
  }, [tenantCode]);

  if (erreur) return <p style={{ color: "#dc2626", fontSize: 14 }}>{tr(erreur)}</p>;
  if (!liens) return <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Chargement…")}</p>;
  const nomFichier = liens.vitrine.split("/").pop();
  const carte = { border: "1px solid #e2e8f0", borderRadius: 14, padding: 16 } as const;
  return (
    <div style={{ display: "grid", gap: 14, color: "#0f172a" }}>
      <div style={carte}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>🌐 {tr("Votre page pour les clients")}</div>
        <p style={{ fontSize: 13, color: "#475569", margin: "4px 0 10px" }}>{tr("Partagez ce lien ou affichez le QR code dans votre établissement.")}</p>
        <LigneLien lien={SITE + liens.vitrine} couleur={couleur} />
        <QrATelecharger lien={SITE + liens.vitrine} titre={liens.nom} phrase={tr("Scannez pour ouvrir notre page")} couleur={couleur} fichier={`qr-code-site-${nomFichier}`} />
      </div>
      {liens.gestion && (
        <div style={{ ...carte, borderColor: "#fecaca", background: "#fffafa" }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>🔒 {tr("Votre gestion interne")}</div>
          <p style={{ fontSize: 13, color: "#475569", margin: "4px 0 10px" }}>{tr("Lien privé : ne l'affichez jamais. Il s'ouvre seulement avec un compte autorisé par vous.")}</p>
          {voirPrive ? (<>
            <LigneLien lien={SITE + liens.gestion} couleur="#b91c1c" />
            <QrATelecharger lien={SITE + liens.gestion} titre={liens.nom} phrase={tr("Gestion interne — privé, réservé au personnel")} couleur="#b91c1c" fichier={`qr-code-gestion-prive-${nomFichier}`} cacherLien />
          </>) : (
            <button onClick={() => setVoirPrive(true)} style={{ width: "100%", padding: 12, border: "1.5px solid #b91c1c", background: "white", color: "#b91c1c", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>{tr("👁️ Afficher le lien et le QR code privés")}</button>
          )}
        </div>
      )}
    </div>
  );
}
