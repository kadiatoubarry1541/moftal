import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import { getSessionUser, isAdmin, isMasterAdmin } from "../utils/auth";
import { localeDate, trHors, useTraduction } from "../i18n/traduction";

// Avis vérifiés : écrits seulement par de vrais clients, après un rendez-vous, une visite,
// une commande livrée, ou pour un élève inscrit (contrôlé par le serveur).
const API = `${config.API_BASE_URL}/avis`;
const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });

export interface Avis { id: number; auteur: string | null; source: string; note: number; commentaire: string | null; created_at: string }

const VERIFIE: Record<string, string> = { rendez_vous: "Rendez-vous vérifié", patient: "Visite vérifiée", eleve: "Parent ou élève de l'école" };

const Etoiles = ({ note, taille = 16 }: { note: number; taille?: number }) => (
  <span role="img" aria-label={`${note}/5`} style={{ fontSize: taille, letterSpacing: 1, color: "#f59e0b", whiteSpace: "nowrap" }}>
    {"★".repeat(Math.round(note))}<span style={{ color: "#d1d5db" }}>{"★".repeat(5 - Math.round(note))}</span>
  </span>
);

/** Un avis ; l'administration voit en plus le bouton pour le retirer. */
export function CarteAvis({ a, titre, onRetire }: { a: Avis; titre?: string | null; onRetire: () => void }) {
  const { tr } = useTraduction();
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const moi = getSessionUser();
  const admin = !!moi && !!localStorage.getItem("token") && (isAdmin(moi) || isMasterAdmin(moi));
  const retirer = async () => {
    if (!window.confirm(tr("Retirer cet avis ? Il disparaît du site et ne compte plus dans la note. Son auteur ne pourra pas le republier."))) return;
    setEnvoi(true); setErreur("");
    try {
      const r = await fetch(`${API}/${a.id}`, { method: "DELETE", headers: entetes() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) { setErreur(trHors(d.message || "L'avis n'a pas été retiré. Réessayez.")); return; }
      onRetire();
    } catch { setErreur(tr("L'avis n'a pas été retiré. Réessayez.")); }
    finally { setEnvoi(false); }
  };
  return (
    <div style={{ background: "white", color: "#0f172a", border: "1px solid #e2e8f0", borderRadius: 12, padding: "12px 14px", textAlign: "start" }}>
      {titre && <p style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 800, color: "#15803d" }}>{titre}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "2px 10px", fontSize: 14 }}>
        <strong>{a.auteur || tr("Client")}</strong><Etoiles note={a.note} />
      </div>
      {a.commentaire && <p style={{ margin: "6px 0 0", fontSize: 14, color: "#334155", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{a.commentaire}</p>}
      <p style={{ margin: "6px 0 0", fontSize: 12, color: "#64748b" }}>
        ✓ {tr(VERIFIE[a.source] || "Achat vérifié")} · {new Date(a.created_at).toLocaleDateString(localeDate())}
      </p>
      {admin && (
        <button type="button" onClick={retirer} disabled={envoi} style={{ marginTop: 10, minHeight: 44, padding: "8px 16px", borderRadius: 10, border: "1px solid #fca5a5", background: "#fef2f2", color: "#b91c1c", fontWeight: 700, fontSize: 14, cursor: "pointer", opacity: envoi ? 0.6 : 1 }}>
          🗑️ {envoi ? tr("Envoi…") : tr("Retirer cet avis")}
        </button>
      )}
      {erreur && <p role="alert" style={{ margin: "6px 0 0", fontSize: 14, color: "#dc2626" }}>{erreur}</p>}
    </div>
  );
}

/** Les avis d'un établissement (son site ou sa fiche). Sans avis, rien ne s'affiche, sauf dans sa gestion. */
export default function AvisVerifies({ tenantCode, proId, gestion = false }: { tenantCode?: string; proId?: string; gestion?: boolean }) {
  const { tr } = useTraduction();
  const [d, setD] = useState<{ avis: Avis[]; total: number; moyenne: number } | null>(null);
  const [tout, setTout] = useState(false);
  const adresse = proId ? `pro/${proId}` : tenantCode ? `site/${encodeURIComponent(tenantCode)}` : "";

  const charger = useCallback(() => {
    if (!adresse) return;
    fetch(`${API}/${adresse}`).then(r => r.json()).then(r => { if (r.success) setD(r); }).catch(() => {});
  }, [adresse]);
  useEffect(charger, [charger]);

  const regle = gestion && <p style={{ margin: "0 0 14px", fontSize: 14, color: "#475569" }}>{tr("Seuls de vrais clients, patients ou parents peuvent donner un avis. Il est publié tout de suite sur votre site. Un avis injurieux ? L'administration de Moftal peut le retirer.")}</p>;
  if (!d?.total) return gestion ? <section style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 20, textAlign: "start" }}>{regle}<p style={{ margin: 0, color: "#64748b", fontSize: 14 }}>{tr("Aucun avis pour le moment.")}</p></section> : null;
  const visibles = tout ? d.avis : d.avis.slice(0, 3);
  return (
    <section style={{ background: "white", color: "#0f172a", padding: "28px 16px", borderRadius: proId ? 16 : 0, marginBottom: proId ? 24 : 0, textAlign: "start" }}>
      <div style={{ maxWidth: 800, margin: "0 auto" }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, margin: "0 0 4px" }}>{tr("Avis vérifiés")}</h2>
        <p style={{ margin: "0 0 16px", fontSize: 14, color: "#475569" }}>
          <Etoiles note={d.moyenne} taille={18} /> <strong>{d.moyenne.toLocaleString(localeDate())}/5</strong> · {tr("{n} avis de vrais clients", { n: d.total })}
        </p>
        {regle}
        <div style={{ display: "grid", gap: 10 }}>
          {visibles.map(a => <CarteAvis key={a.id} a={a} onRetire={charger} />)}
        </div>
        {d.avis.length > 3 && (
          <button type="button" onClick={() => setTout(v => !v)} style={{ marginTop: 12, background: "none", border: "none", color: "#15803d", fontWeight: 700, fontSize: 14, cursor: "pointer", padding: "8px 0" }}>
            {tout ? tr("Voir moins") : tr("Voir les autres avis")}
          </button>
        )}
      </div>
    </section>
  );
}

/** « Donner mon avis », sous un rendez-vous passé ou une commande livrée. */
export function DonnerAvis({ source, sourceId, mes }: { source: "rendez_vous" | "commande" | "achat" | "patient" | "eleve"; sourceId: string | number; mes: Record<string, number> | null }) {
  const { tr } = useTraduction();
  const [ouvert, setOuvert] = useState(false);
  const [note, setNote] = useState(0);
  const [commentaire, setCommentaire] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [donnee, setDonnee] = useState(0);

  if (!mes) return null;
  const deja = donnee || mes[`${source}:${sourceId}`];
  if (deja) return <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{tr("Votre avis")} : <Etoiles note={deja} /></p>;

  const envoyer = async () => {
    if (!note) { setErreur(tr("Choisissez de 1 à 5 étoiles.")); return; }
    setEnvoi(true); setErreur("");
    try {
      const r = await fetch(API, { method: "POST", headers: entetes(), body: JSON.stringify({ source, sourceId: String(sourceId), note, commentaire }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) { setErreur(trHors(d.message || "Votre avis n'a pas été enregistré. Réessayez.")); return; }
      setDonnee(note);
    } catch { setErreur(tr("Votre avis n'a pas été enregistré. Réessayez.")); }
    finally { setEnvoi(false); }
  };

  if (!ouvert) return (
    <button type="button" onClick={() => setOuvert(true)} className="mt-3 w-full py-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm font-semibold">
      ⭐ {tr("Donner mon avis")}
    </button>
  );
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-gray-900">
      <div className="flex justify-center" role="radiogroup" aria-label={tr("Votre note")}>
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} type="button" role="radio" aria-checked={note === n} aria-label={`${n}/5`} onClick={() => { setNote(n); setErreur(""); }}
            className="w-11 h-11 text-3xl leading-none" style={{ color: n <= note ? "#f59e0b" : "#d1d5db" }}>★</button>
        ))}
      </div>
      <textarea value={commentaire} onChange={e => setCommentaire(e.target.value)} rows={3} maxLength={1000}
        placeholder={tr("Racontez votre expérience (facultatif)")} className="mt-2 w-full rounded-lg border border-gray-300 bg-white p-3 text-sm" />
      <p className="text-xs text-gray-600">{tr("Votre avis est public, avec votre prénom et l'initiale de votre nom.")}</p>
      {erreur && <p role="alert" className="mt-1 text-sm text-red-600">{erreur}</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={envoyer} disabled={envoi} className="flex-1 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold">
          {envoi ? tr("Envoi…") : tr("Publier mon avis")}
        </button>
        <button type="button" onClick={() => setOuvert(false)} className="px-4 py-2.5 rounded-lg bg-gray-200 text-gray-800 text-sm font-semibold">{tr("Annuler")}</button>
      </div>
    </div>
  );
}
