import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTraduction } from "../i18n/traduction";
import { appelCommandes, type CommandePayee } from "../utils/commandesMoftal";

const DUREE_MS = 3000;
const FORMATS = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];

const TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/3gpp"];
const POIDS_MAX = 15 * 1024 * 1024; // même limite que le serveur

/** Copie du fichier choisi, avec un type vidéo imposé : il ne peut être lu que comme une vidéo. */
const commeVideo = async (f: File) => new Blob([await f.arrayBuffer()], { type: TYPES.find(t => t === f.type) ?? "video/mp4" });

/** Durée d'une vidéo prise avec l'appareil photo du téléphone (secondes) ; 0 si elle est illisible. */
const dureeDe = (f: Blob) => new Promise<number>(ok => {
  const v = document.createElement("video"), url = URL.createObjectURL(f);
  const finir = (d: number) => { URL.revokeObjectURL(url); ok(d); };
  v.preload = "metadata"; v.onloadedmetadata = () => finir(v.duration); v.onerror = () => finir(0); v.src = url;
});

/** Le client filme 3 secondes : il a reçu la commande et il est satisfait. Le vendeur est alors payé. */
export default function VideoConfirmation({ commande, onFermer, onConfirme }: { commande: CommandePayee; onFermer: () => void; onConfirme: () => void }) {
  const { tr } = useTraduction();
  const ecran = useRef<HTMLVideoElement>(null);
  const flux = useRef<MediaStream | null>(null);
  const [etat, setEtat] = useState<"attente" | "pret" | "filme" | "fini" | "sans-camera">("attente");
  const [video, setVideo] = useState<Blob | null>(null);
  const [apercu, setApercu] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const vivant = useRef(true);

  const fermerCamera = () => { flux.current?.getTracks().forEach(t => t.stop()); flux.current = null; };
  const ouvrirCamera = useCallback(async () => {
    setVideo(null); setErreur(""); setEtat("attente");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setEtat("sans-camera"); return; }
    const image = { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } };
    try {
      const f = await navigator.mediaDevices.getUserMedia({ video: image, audio: true }).catch(() => navigator.mediaDevices.getUserMedia({ video: image }));
      if (!vivant.current) { f.getTracks().forEach(t => t.stop()); return; }
      flux.current = f;
      setEtat("pret");
    } catch { if (vivant.current) setEtat("sans-camera"); }
  }, []);
  useEffect(() => { vivant.current = true; ouvrirCamera(); return () => { vivant.current = false; fermerCamera(); }; }, [ouvrirCamera]);
  useEffect(() => { if (etat === "pret" && ecran.current) ecran.current.srcObject = flux.current; }, [etat]);
  useEffect(() => {
    if (!video) { setApercu(""); return; }
    const url = URL.createObjectURL(video); setApercu(url);
    return () => URL.revokeObjectURL(url);
  }, [video]);

  const filmer = () => {
    if (!flux.current) return;
    const format = FORMATS.find(f => MediaRecorder.isTypeSupported?.(f));
    const r = new MediaRecorder(flux.current, { ...(format && { mimeType: format }), videoBitsPerSecond: 1_200_000 });
    const morceaux: Blob[] = [];
    r.ondataavailable = e => { if (e.data.size) morceaux.push(e.data); };
    r.onstop = () => {
      fermerCamera();
      if (!vivant.current) return;
      setVideo(new Blob(morceaux, { type: (r.mimeType || format || "video/webm").split(";")[0] })); setEtat("fini");
    };
    r.start(); setEtat("filme");
    setTimeout(() => { if (r.state !== "inactive") r.stop(); }, DUREE_MS);
  };
  const choisir = async (f?: File) => {
    if (!f) return;
    if (f.type && !f.type.startsWith("video/")) { setErreur("Choisissez une vidéo."); return; }
    if (f.size > POIDS_MAX) { setErreur("Vidéo trop lourde : filmez 3 secondes, en qualité normale."); return; }
    const copie = await commeVideo(f);
    const d = await dureeDe(copie);
    if (d > DUREE_MS / 1000 + 1) { setErreur("Vidéo trop longue : 3 secondes au maximum."); return; }
    setErreur(""); setVideo(copie); setEtat("fini");
  };
  const envoyer = async () => {
    if (!video || envoi) return;
    setEnvoi(true); setErreur("");
    try {
      const corps = new FormData();
      corps.append("video", video, `confirmation.${video.type.includes("mp4") ? "mp4" : video.type.includes("quicktime") ? "mov" : "webm"}`);
      await appelCommandes(`moi/achats/${commande.id}/valider`, corps);
      onConfirme();
    } catch (e) { setErreur((e as Error).message); setEnvoi(false); }
  };

  const bouton = { padding: 14, borderRadius: 12, border: "none", fontWeight: 800, fontSize: 15, cursor: "pointer", width: "100%" } as const;
  const cadre = { width: "100%", height: 280, objectFit: "cover", background: "black", borderRadius: 14, display: "block" } as const;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" style={{ background: "white", color: "#0f172a", width: "100%", maxWidth: 520, maxHeight: "94vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 18px 26px", boxSizing: "border-box", display: "grid", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 18, fontWeight: 800 }}>🎥 {tr("Confirmer la commande {n}", { n: commande.numero })}</div>
          <button type="button" onClick={onFermer} disabled={envoi} aria-label={tr("Fermer")} style={{ border: "none", background: "#f1f5f9", color: "#0f172a", borderRadius: 10, width: 40, height: 40, cursor: "pointer", fontSize: 18 }}>✕</button>
        </div>
        <p style={{ margin: 0, fontSize: 14, color: "#334155" }}>{tr("Montrez le produit et dites que vous l'avez reçu et que vous êtes satisfait. Après votre vidéo, le vendeur est payé. Seul Moftal peut la voir.")}</p>
        {etat === "attente" && <p style={{ textAlign: "center", color: "#64748b" }}>{tr("Ouverture de la caméra…")}</p>}
        {(etat === "pret" || etat === "filme") && <video ref={ecran} autoPlay muted playsInline style={cadre} />}
        {etat === "pret" && <button type="button" onClick={filmer} style={{ ...bouton, background: "#dc2626", color: "white" }}>⏺ {tr("Filmer 3 secondes")}</button>}
        {etat === "filme" && <div role="status" style={{ ...bouton, background: "#fee2e2", color: "#991b1b", textAlign: "center", boxSizing: "border-box" }}>🔴 {tr("Ça filme…")}</div>}
        {etat === "sans-camera" && (
          <label style={{ ...bouton, background: "#166534", color: "white", textAlign: "center", boxSizing: "border-box" }}>
            📷 {tr("Prendre la vidéo (3 secondes)")}
            <input type="file" accept="video/*" capture="environment" onChange={e => choisir(e.target.files?.[0])} style={{ position: "absolute", opacity: 0, width: 1, height: 1 }} />
          </label>
        )}
        {etat === "fini" && apercu && (<>
          <video src={apercu} controls playsInline style={cadre} />
          <button type="button" onClick={envoyer} disabled={envoi} style={{ ...bouton, background: "#166534", color: "white", opacity: envoi ? 0.6 : 1 }}>{envoi ? tr("Envoi…") : tr("✅ J'ai reçu et je suis satisfait")}</button>
          <button type="button" onClick={ouvrirCamera} disabled={envoi} style={{ ...bouton, background: "#f1f5f9", color: "#334155" }}>{tr("Recommencer")}</button>
        </>)}
        {erreur && <p role="alert" style={{ margin: 0, color: "#b91c1c", fontWeight: 700, fontSize: 14 }}>{tr(erreur)}</p>}
      </div>
    </div>, document.body);
}
