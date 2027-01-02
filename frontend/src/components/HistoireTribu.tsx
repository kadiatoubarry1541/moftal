import { useEffect, useState } from "react";
import { useTraduction, trHors } from "../i18n/traduction";

const API = (import.meta.env.VITE_API_URL || "http://localhost:5002").replace(/\/api\/?$/, "");
const entetes = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

interface Histoire {
  id: number;
  ethnie: string;
  auteur_nom: string;
  titre: string;
  contenu: string;
  statut: "en_attente" | "validee" | "refusee";
}

// L'histoire de la tribu : écrite par ses membres, enregistrée sur le serveur, et
// visible par toute la tribu seulement quand l'admin l'a validée.
export default function HistoireTribu({ ethnie, estAdmin }: { ethnie: string | null; estAdmin: boolean }) {
  const { tr } = useTraduction();
  const [histoires, setHistoires] = useState<Histoire[]>([]);
  const [aValider, setAValider] = useState<Histoire[]>([]);
  const [erreur, setErreur] = useState("");
  const [ouverte, setOuverte] = useState<number | null>(null);
  const [form, setForm] = useState(false);
  const [titre, setTitre] = useState("");
  const [contenu, setContenu] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState("");

  const charger = () => {
    setErreur("");
    if (ethnie) {
      fetch(`${API}/api/racines/histoires`, { headers: entetes() })
        .then(r => r.json())
        .then(d => { if (!d.success) throw new Error(); setHistoires(d.histoires || []); })
        .catch(() => setErreur(tr("Impossible de charger l'histoire de la tribu.")));
    }
    if (estAdmin) {
      fetch(`${API}/api/racines/histoires/a-valider`, { headers: entetes() })
        .then(r => r.json())
        .then(d => { if (d.success) setAValider(d.histoires || []); })
        .catch(() => {});
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rechargé quand l'ethnie change
  useEffect(charger, [ethnie, estAdmin]);

  const envoyer = async () => {
    setEnvoi(true); setMessage("");
    try {
      const r = await fetch(`${API}/api/racines/histoires`, { method: "POST", headers: entetes(), body: JSON.stringify({ titre, contenu }) });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.message || tr("Erreur : l'histoire n'a pas été enregistrée."));
      setTitre(""); setContenu(""); setForm(false);
      setMessage(tr("Merci ! Ton histoire est enregistrée. Elle sera visible par toute la tribu quand l'admin l'aura validée."));
      charger();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : tr("Erreur : l'histoire n'a pas été enregistrée."));
    } finally {
      setEnvoi(false);
    }
  };

  const decider = async (id: number, decision: "valider" | "refuser") => {
    try {
      const r = await fetch(`${API}/api/racines/histoires/${id}/decision`, { method: "POST", headers: entetes(), body: JSON.stringify({ decision }) });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.message);
      setAValider(l => l.filter(h => h.id !== id));
      charger();
    } catch {
      alert(tr("La décision n'a pas été enregistrée. Réessaie."));
    }
  };

  const carte: React.CSSProperties = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 14, padding: 16, marginBottom: 12 };
  const bouton: React.CSSProperties = { border: "none", borderRadius: 10, padding: "8px 14px", fontWeight: 700, fontSize: 14, cursor: "pointer" };

  return (
    <div style={{ marginBottom: 24 }}>
      {/* Admin : les histoires de toutes les tribus qui attendent la validation */}
      {estAdmin && aValider.length > 0 && (
        <div style={{ ...carte, border: "2px solid #f59e0b", background: "#fffbeb" }}>
          <h3 style={{ fontSize: 16, fontWeight: 800, color: "#92400e", margin: "0 0 10px" }}>
            👑 {tr("À valider")} ({aValider.length})
          </h3>
          {aValider.map(h => (
            <div key={h.id} style={{ borderTop: "1px solid #fde68a", paddingTop: 10, marginTop: 10 }}>
              <p style={{ margin: 0, fontSize: 12, color: "#92400e", fontWeight: 700 }}>{h.ethnie} · {h.auteur_nom}</p>
              <p style={{ margin: "2px 0 6px", fontWeight: 800, color: "#1e293b" }}>{h.titre}</p>
              <p style={{ margin: "0 0 10px", fontSize: 14, color: "#334155", whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{h.contenu}</p>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" onClick={() => decider(h.id, "valider")} style={{ ...bouton, background: "#16a34a", color: "#fff" }}>✅ {tr("Valider")}</button>
                <button type="button" onClick={() => decider(h.id, "refuser")} style={{ ...bouton, background: "#fee2e2", color: "#b91c1c" }}>✕ {tr("Refuser")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {ethnie && (
        <div style={carte}>
          <h3 style={{ fontSize: 18, fontWeight: 800, color: "#1e293b", margin: "0 0 4px" }}>📜 {tr("L'histoire de la tribu")}</h3>
          <p style={{ margin: "0 0 12px", fontSize: 13, color: "#64748b" }}>
            {tr("Écrite par les membres de la tribu, publiée après validation.")}
          </p>

          {erreur && <p style={{ color: "#b91c1c", fontSize: 14 }}>{trHors(erreur)}</p>}

          {!erreur && histoires.length === 0 && (
            <p style={{ fontSize: 14, color: "#64748b", margin: "0 0 12px" }}>{tr("Aucune histoire pour le moment. Tu peux écrire la première.")}</p>
          )}

          {histoires.map(h => (
            <div key={h.id} style={{ borderTop: "1px solid #f1f5f9", padding: "10px 0" }}>
              <button
                type="button"
                onClick={() => setOuverte(o => (o === h.id ? null : h.id))}
                style={{ background: "none", border: "none", padding: 0, textAlign: "left", width: "100%", cursor: "pointer" }}
              >
                <span style={{ display: "block", fontWeight: 800, color: "#1e293b", fontSize: 15 }}>{h.titre} {ouverte === h.id ? "▲" : "▼"}</span>
                <span style={{ display: "block", fontSize: 12, color: "#64748b" }}>
                  {tr("Par {nom}", { nom: h.auteur_nom || "—" })}
                  {h.statut === "en_attente" && <strong style={{ color: "#b45309" }}> · {tr("En attente de validation")}</strong>}
                </span>
              </button>
              {ouverte === h.id && (
                <p style={{ margin: "8px 0 0", fontSize: 14, color: "#334155", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{h.contenu}</p>
              )}
            </div>
          ))}

          {message && <p style={{ fontSize: 14, color: "#166534", background: "#f0fdf4", borderRadius: 10, padding: "8px 12px" }}>{trHors(message)}</p>}

          {form ? (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              <input
                value={titre} onChange={e => setTitre(e.target.value)} maxLength={200}
                placeholder={tr("Titre (ex. Nos origines)")}
                style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: "10px 12px", fontSize: 15 }}
              />
              <textarea
                value={contenu} onChange={e => setContenu(e.target.value)} maxLength={20000} rows={8}
                placeholder={tr("Raconte l'histoire de ta tribu : d'où elle vient, ses grands moments, ses traditions…")}
                style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: "10px 12px", fontSize: 15, resize: "vertical" }}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" disabled={envoi || titre.trim().length < 3 || contenu.trim().length < 30} onClick={envoyer}
                  style={{ ...bouton, background: "#1a8f1a", color: "#fff", opacity: envoi || titre.trim().length < 3 || contenu.trim().length < 30 ? 0.5 : 1 }}>
                  {envoi ? "…" : tr("Envoyer à l'admin")}
                </button>
                <button type="button" onClick={() => setForm(false)} style={{ ...bouton, background: "#f1f5f9", color: "#334155" }}>{tr("Annuler")}</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => { setForm(true); setMessage(""); }} style={{ ...bouton, marginTop: 8, background: "#1a8f1a", color: "#fff" }}>
              ✍️ {tr("Écrire l'histoire de ma tribu")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
