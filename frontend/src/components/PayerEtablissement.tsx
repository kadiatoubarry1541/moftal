import { useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { useTraduction, trHors } from "../i18n/traduction";
import { getSessionUser, type UserData } from "../utils/auth";
import { cheminConnexion } from "../utils/connexionRetour";
import { livraisonOfferte, useOptionsPaiement, type OptionsPaiement } from "../utils/optionsPaiement";
import PaymentModal from "./PaymentModal";

// Payer un établissement depuis son site. Le serveur fixe le montant d'une commande
// (prix de la gestion) et vérifie que celui qui paie un service est déjà client.
const API = `${config.API_BASE_URL}/paiement-pro`;
const gnf = (n: number) => `${(Number(n) || 0).toLocaleString("fr-FR")} GNF`;

interface Client { nom: string; telephone: string; adresse?: string; motif?: string; mode?: string }
interface Article { id: number | string; quantite: number }

export function FenetrePaiement({ chemin, livraison, nomEtablissement, couleur, genre, articles, nomArticle, total = 0, client, onPaye, onFermer }: {
  chemin: string; livraison: OptionsPaiement["livraison"]; nomEtablissement?: string; couleur: string; genre: "commande" | "service";
  articles?: Article[]; nomArticle?: string | null; total?: number; client?: Client; onPaye?: () => void; onFermer: () => void;
}) {
  const { tr } = useTraduction();
  const moi: Partial<UserData> = getSessionUser() || {};
  const [form, setForm] = useState({
    nom: client?.nom || [moi.prenom, moi.nomFamille].filter(Boolean).join(" "),
    telephone: client?.telephone || moi.tel1 || moi.telephone || "",
    mode: client?.mode || "livraison", adresse: client?.adresse || "", motif: client?.motif || "", montant: "",
  });
  const [quantite, setQuantite] = useState(1);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [paiement, setPaiement] = useState<{ id: string; montant: number } | null>(null);
  const [paye, setPaye] = useState(false);
  const seul = !!nomArticle; // un seul article, sans panier : on choisit la quantité ici
  const produits = seul ? quantite : (articles || []).reduce((n, a) => n + a.quantite, 0);
  const sousTotal = seul ? total * quantite : total;
  // Même règle que le serveur, qui fixe le vrai montant
  const fraisLivraison = form.mode !== "livraison" || livraisonOfferte(livraison, produits, sousTotal) ? 0 : livraison.prix;
  const changer = (c: Partial<typeof form>) => setForm(f => ({ ...f, ...c }));

  const continuer = async () => {
    if (envoi) return;
    setEnvoi(true); setErreur("");
    try {
      const r = await fetch(`${API}/${chemin}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
        body: JSON.stringify({
          nom: form.nom, telephone: form.telephone, motif: form.motif,
          ...(genre === "commande"
            ? { articles: seul ? [{ id: articles?.[0]?.id, quantite }] : articles, quantite, mode: form.mode, adresse: form.adresse }
            : { montant: Number(form.montant.replace(/\D/g, "")) }),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) { setErreur(tr(d.message || "Le paiement n'a pas pu être préparé. Réessayez.")); return; }
      setPaiement({ id: d.id, montant: d.montant });
    } catch { setErreur(tr("Pas de connexion. Vérifiez internet puis réessayez.")); }
    finally { setEnvoi(false); }
  };

  const champ: CSSProperties = { padding: 12, border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 14, fontFamily: "inherit", width: "100%", boxSizing: "border-box", color: "#0f172a", background: "white" };
  if (paiement) return createPortal(
    <div style={{ position: "relative", zIndex: 1100 }}>
      <PaymentModal isOpen amount={paiement.montant} purpose="paiement_pro" relatedId={paiement.id}
        description={nomEtablissement ? tr("Paiement à {nom}", { nom: nomEtablissement }) : tr("Paiement à l'établissement")}
        onSuccess={() => setPaye(true)}
        onClose={() => { if (paye) { onFermer(); onPaye?.(); } else setPaiement(null); }} />
    </div>, document.body);

  return createPortal(
    <div onClick={e => { if (e.target === e.currentTarget && !envoi) onFermer(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" style={{ background: "white", color: "#0f172a", width: "100%", maxWidth: 520, maxHeight: "92vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "20px 18px 28px", boxSizing: "border-box", textAlign: "start" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800 }}>💳 {genre === "commande" ? tr("Payer ma commande") : tr("Payer l'établissement")}</div>
            {(nomArticle || nomEtablissement) && <div style={{ fontSize: 13, color: "#64748b" }}>{nomArticle || nomEtablissement}</div>}
          </div>
          <button type="button" onClick={onFermer} disabled={envoi} aria-label={tr("Fermer")} style={{ border: "none", background: "#f1f5f9", color: "#0f172a", borderRadius: 10, width: 36, height: 36, cursor: "pointer", fontSize: 18, flexShrink: 0 }}>✕</button>
        </div>
        <div style={{ display: "grid", gap: 10 }}>
          {genre === "service" && (<>
            <input value={form.montant} onChange={e => changer({ montant: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder={tr("Montant en GNF *")} style={{ ...champ, fontSize: 18, fontWeight: 800 }} />
            <input value={form.motif} onChange={e => changer({ motif: e.target.value })} placeholder={tr("Ce que vous payez (ex. consultation) *")} style={champ} />
          </>)}
          {seul && (
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>{tr("Quantité")}</span>
              <button type="button" aria-label={tr("Retirer")} onClick={() => setQuantite(q => Math.max(1, q - 1))} style={{ ...champ, width: 44, fontWeight: 800 }}>−</button>
              <b>{quantite}</b>
              <button type="button" aria-label={tr("Ajouter")} onClick={() => setQuantite(q => Math.min(1000, q + 1))} style={{ ...champ, width: 44, fontWeight: 800 }}>+</button>
            </div>
          )}
          {genre === "commande" && !client && (
            <div style={{ display: "flex", gap: 8 }}>
              {[["livraison", tr("🛵 Livraison")], ["emporter", tr("Je viens chercher")]].map(([v, l]) => (
                <button key={v} type="button" onClick={() => changer({ mode: v })} style={{ ...champ, fontWeight: 700, cursor: "pointer", borderColor: form.mode === v ? couleur : "#e2e8f0", color: form.mode === v ? couleur : "#334155" }}>{l}</button>
              ))}
            </div>
          )}
          {!client && form.mode === "livraison" && genre === "commande" && (
            <input value={form.adresse} onChange={e => changer({ adresse: e.target.value })} placeholder={tr("Adresse à Conakry (quartier, repère) *")} autoComplete="street-address" style={champ} />
          )}
          {!client && (<>
            <input value={form.nom} onChange={e => changer({ nom: e.target.value })} placeholder={tr("Votre nom *")} autoComplete="name" style={champ} />
            <input value={form.telephone} onChange={e => changer({ telephone: e.target.value })} placeholder={tr("Votre téléphone *")} type="tel" autoComplete="tel" style={champ} />
          </>)}
        </div>
        {genre === "commande" && (
          <div style={{ marginTop: 14, fontSize: 14, display: "grid", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}><span>{tr("Produits")} ({produits})</span><span>{gnf(sousTotal)}</span></div>
            {form.mode === "livraison" && (<>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>{tr("Livraison (tout Conakry)")}</span><b style={{ color: fraisLivraison ? "#0f172a" : "#166534" }}>{fraisLivraison ? gnf(fraisLivraison) : tr("Gratuite")}</b></div>
              {fraisLivraison > 0 && <div style={{ color: "#166534", fontSize: 13 }}>🚚 {livraison.minimum > 0
                ? tr("Livraison gratuite dès {n} produits et {montant} d'achats.", { n: livraison.offerteDes, montant: gnf(livraison.minimum) })
                : tr("Livraison gratuite dès {n} produits.", { n: livraison.offerteDes })}</div>}
            </>)}
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, fontSize: 17 }}><span>{tr("Total")}</span><span style={{ color: couleur }}>{gnf(sousTotal + fraisLivraison)}</span></div>
            <div style={{ color: "#475569", fontSize: 12 }}>🔒 {tr("Moftal garde votre argent. Le vendeur est payé quand vous confirmez, ou 3 jours après la livraison si vous ne signalez aucun problème.")}</div>
          </div>
        )}
        {erreur && <p role="alert" style={{ color: "#b91c1c", fontSize: 14, fontWeight: 600, margin: "12px 0 0" }}>{trHors(erreur)}</p>}
        <button type="button" onClick={continuer} disabled={envoi}
          style={{ width: "100%", marginTop: 14, padding: 14, background: couleur, color: "white", border: "none", borderRadius: 12, fontWeight: 800, fontSize: 15, cursor: "pointer", opacity: envoi ? 0.6 : 1 }}>
          {envoi ? tr("Chargement…") : tr("Continuer vers le paiement")}
        </button>
      </div>
    </div>, document.body);
}

/** « Payer et commander ». Si ce paiement n'est pas possible (pas ouvert, prix pas fixé), on montre `children`. */
export function PayerCommande({ tenantCode, nomEtablissement, couleur, articles, nomArticle, total, client, onPaye, style, children }: {
  tenantCode: string; nomEtablissement?: string; couleur: string; articles: Article[]; nomArticle?: string | null; total: number;
  client?: Client; onPaye?: () => void; style?: CSSProperties; children: ReactNode;
}) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const o = useOptionsPaiement(encodeURIComponent(tenantCode));
  const [ouvert, setOuvert] = useState(false);
  if ((o?.genre !== "commande" || !(total > 0)) && !ouvert) return <>{children}</>;
  return (
    <>
      <button type="button" style={style} onClick={() => localStorage.getItem("token") ? setOuvert(true) : navigate(cheminConnexion())}>
        💳 {nomArticle ? tr("Acheter") : tr("Payer et commander")}
      </button>
      {ouvert && o && <FenetrePaiement chemin={encodeURIComponent(tenantCode)} livraison={o.livraison} {...{ nomEtablissement, couleur, articles, nomArticle, total, client, onPaye }} genre="commande" onFermer={() => setOuvert(false)} />}
    </>
  );
}

/** « Payer » en haut du site d'une clinique, d'une école… : pour ceux qui sont déjà clients. */
export function PayerService({ tenantCode }: { tenantCode: string }) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const o = useOptionsPaiement(encodeURIComponent(tenantCode));
  const [ouvert, setOuvert] = useState(false);
  if (o?.genre !== "service") return null;
  return (
    <>
      <button type="button" onClick={() => localStorage.getItem("token") ? setOuvert(true) : navigate(cheminConnexion())}
        style={{ background: "white", color: "#1a8f1a", border: "1.5px solid #1a8f1a", borderRadius: 10, padding: "8px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
        💳 {tr("Payer")}
      </button>
      {ouvert && <FenetrePaiement chemin={encodeURIComponent(tenantCode)} livraison={o.livraison} couleur="#1a8f1a" genre="service" onFermer={() => setOuvert(false)} />}
    </>
  );
}
