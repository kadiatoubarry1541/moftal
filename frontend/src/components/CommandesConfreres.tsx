import { useCallback, useEffect, useMemo, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import { ecrireAuConfrere } from "../utils/ecrirePro";

// Commandes entre confrères : catalogue, commandes passées et reçues
// (règles vérifiées par le serveur : backend/src/services/commandesConfreres.js).

interface Reponse { success?: boolean; message?: string; code?: string }
export type Appeler = <T, >(methode: string, chemin?: string, corps?: unknown) => Promise<T & Reponse>;
interface Article { nom: string; unite: string | null; prix: number; quantite: number }
interface Commande {
  id: string; numero: string; lienId: string | null; autre: string; articles: Article[];
  sousTotal: number; remise: number; total: number; recu: number; note: string | null; raison: string | null;
  statut: "envoyee" | "acceptee" | "expediee" | "recue" | "refusee" | "annulee"; date: string;
}
interface Liste { passees: Commande[]; recues: Commande[]; catalogue: { possible: boolean; ouvert: boolean; minimum: number } }
interface Produit { id: number; nom: string; categorie: string | null; unite: string | null; prix: number }
interface Rangement { produits: { id: number; nom: string; unite: string | null }[]; propose: (number | null)[] }

const gnf = (n: number) => `${n.toLocaleString("fr-FR")} GNF`;
const entier = (s: string) => Number(s.replace(/\D/g, "").slice(0, 10));
const champ = "w-full min-h-[46px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-base";
const bloc = "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-4";
const ECHEC = "L'action n'a pas été enregistrée. Réessayez.";

export function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="font-bold text-gray-900 dark:text-gray-100 mb-2">{titre}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

export function Bouton({ plein, ...p }: { plein?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`min-h-[44px] px-4 rounded-xl text-sm font-bold disabled:opacity-50 ${plein ? "bg-green-700 hover:bg-green-800 text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-100"}`} />;
}

const Alerte = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="my-3 px-4 py-3 rounded-xl bg-red-50 text-red-800 text-sm font-medium">{children}</p>
);

/** Le catalogue d'un confrère : on choisit les quantités, puis on envoie la commande. */
export function Catalogue({ lienId, appeler, fermer, envoyee }: { lienId: string; appeler: Appeler; fermer: () => void; envoyee: () => void }) {
  const { tr } = useTraduction();
  const [d, setD] = useState<{ vendeur: string; minimum: number; produits: Produit[] } | null>(null);
  const [erreur, setErreur] = useState("");
  const [cherche, setCherche] = useState("");
  const [panier, setPanier] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    const r = await appeler<{ vendeur: string; minimum: number; produits: Produit[] }>("GET", `/commandes/catalogue/${lienId}`);
    if (r.success) setD(r); else setErreur(r.message || "Le catalogue ne s'ouvre pas. Réessayez.");
  }, [appeler, lienId]);
  useEffect(() => { void charger(); }, [charger]);

  const choisis = useMemo(() => (d?.produits || []).filter(p => panier[p.id] > 0), [d, panier]);
  const total = choisis.reduce((t, p) => t + p.prix * panier[p.id], 0);
  const visibles = (d?.produits || []).filter(p => `${p.nom} ${p.categorie || ""}`.toLowerCase().includes(cherche.trim().toLowerCase()));
  const mettre = (id: number, n: number) => setPanier(q => ({ ...q, [id]: Math.min(Math.max(n, 0), 100000) }));

  const envoyer = async () => {
    setEnvoi(true); setErreur("");
    const r = await appeler("POST", "/commandes", { lienId, note, total, articles: choisis.map(p => ({ id: p.id, quantite: panier[p.id] })) });
    setEnvoi(false);
    if (r.success) { envoyee(); return; }
    setErreur(r.message || ECHEC);
    void charger(); // un prix a pu changer
  };

  return (<>
    <Bouton onClick={fermer}>← {tr("Mes confrères")}</Bouton>
    {d && <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-4">{tr("Commander chez {nom}", { nom: d.vendeur })}</h2>}
    {!!d?.minimum && <p className="text-sm text-gray-600 dark:text-gray-300">{tr("Commande minimum : {montant}", { montant: gnf(d.minimum) })}</p>}
    {erreur && <Alerte>{tr(erreur)}</Alerte>}
    {!d && !erreur && <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>}
    {d && !d.produits.length && <p className="text-center text-gray-600 dark:text-gray-300 py-10">{tr("Aucun produit avec un prix pour le moment.")}</p>}
    {d && d.produits.length > 0 && (<>
      <input type="search" className={`${champ} my-3`} value={cherche} onChange={e => setCherche(e.target.value)} placeholder={tr("Chercher un produit")} aria-label={tr("Chercher un produit")} />
      <ul className="space-y-2">
        {visibles.map(p => (
          <li key={p.id} className={`${bloc} !p-3 flex flex-wrap items-center gap-3`}>
            <span className="flex-1 min-w-[140px]">
              <span className="block font-bold text-gray-900 dark:text-gray-100 break-words">{p.nom}</span>
              <span className="block text-sm text-gray-600 dark:text-gray-300">{gnf(p.prix)}{p.unite ? ` / ${p.unite}` : ""}</span>
            </span>
            <span className="flex items-center gap-1">
              <Bouton onClick={() => mettre(p.id, (panier[p.id] || 0) - 1)} disabled={!panier[p.id]} aria-label={tr("Moins de {nom}", { nom: p.nom })}>−</Bouton>
              <input inputMode="numeric" className={`${champ} !w-20 text-center`} value={panier[p.id] || ""} placeholder="0" aria-label={tr("Quantité de {nom}", { nom: p.nom })}
                onChange={e => mettre(p.id, entier(e.target.value))} />
              <Bouton onClick={() => mettre(p.id, (panier[p.id] || 0) + 1)} aria-label={tr("Plus de {nom}", { nom: p.nom })}>+</Bouton>
            </span>
          </li>
        ))}
      </ul>
      {choisis.length > 0 && (
        <div className={`${bloc} mt-4`}>
          <label className="text-sm font-semibold text-gray-700 dark:text-gray-200">{tr("Message pour le vendeur (facultatif)")}
            <textarea className={`${champ} py-2`} rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <p className="flex justify-between font-bold text-lg text-gray-900 dark:text-gray-100 my-3"><span>{tr("Total")}</span><span>{gnf(total)}</span></p>
          {total < d.minimum && <p className="text-sm text-amber-800 dark:text-amber-300 mb-2">{tr("Il manque {montant} pour atteindre le minimum.", { montant: gnf(d.minimum - total) })}</p>}
          <Bouton plein disabled={envoi || total < d.minimum} onClick={envoyer}>{tr("Envoyer la commande")}</Bouton>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-3">{tr("Rien à payer ici : vous vous arrangez avec le vendeur, et il écrit ce qu'il a reçu.")}</p>
        </div>
      )}
    </>)}
  </>);
}

const STATUTS: Record<Commande["statut"], [string, string]> = {
  envoyee: ["En attente de réponse", "bg-amber-100 text-amber-900"],
  acceptee: ["Acceptée", "bg-blue-100 text-blue-900"],
  expediee: ["Envoyée", "bg-blue-100 text-blue-900"],
  recue: ["Reçue", "bg-green-100 text-green-900"],
  refusee: ["Refusée", "bg-gray-200 text-gray-800"],
  annulee: ["Annulée", "bg-gray-200 text-gray-800"],
};

export function Commandes({ appeler, apres }: { appeler: Appeler; apres: () => Promise<void> }) {
  const { tr } = useTraduction();
  const [d, setD] = useState<Liste | null>(null);
  const [erreur, setErreur] = useState("");

  const charger = useCallback(async () => {
    const r = await appeler<Liste>("GET", "/commandes");
    if (r.success) setD(r); else setErreur(r.message || "Les commandes ne s'ouvrent pas. Réessayez.");
  }, [appeler]);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (chemin: string, corps?: unknown, methode = "POST"): Promise<Reponse> => {
    setErreur("");
    const r = await appeler(methode, `/commandes${chemin}`, corps);
    if (!r.success && r.code !== "STOCK") setErreur(r.message || ECHEC);
    await Promise.all([charger(), apres()]);
    return r;
  };

  if (!d) return erreur ? <Alerte>{tr(erreur)}</Alerte> : <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>;
  return (<>
    {erreur && <Alerte>{tr(erreur)}</Alerte>}
    {d.recues.length > 0 && <Section titre={tr("Commandes reçues")}>{d.recues.map(c => <Fiche key={c.id} c={c} vendeur agir={agir} appeler={appeler} />)}</Section>}
    {d.passees.length > 0 && <Section titre={tr("Mes commandes")}>{d.passees.map(c => <Fiche key={c.id} c={c} agir={agir} appeler={appeler} />)}</Section>}
    {!d.recues.length && !d.passees.length && (
      <div className="text-center py-8">
        <p className="font-bold text-lg text-gray-900 dark:text-gray-100">{tr("Aucune commande pour le moment")}</p>
        <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{tr("Le bouton « Commander » apparaît à côté des confrères qui ont ouvert leur catalogue.")}</p>
      </div>
    )}
    {d.catalogue.possible && <Reglage key={`${d.catalogue.ouvert}-${d.catalogue.minimum}`} catalogue={d.catalogue} agir={agir} />}
  </>);
}

type Agir = (chemin: string, corps?: unknown, methode?: string) => Promise<Reponse>;

/** Ouvrir ou fermer son catalogue aux confrères. */
function Reglage({ catalogue, agir }: { catalogue: Liste["catalogue"]; agir: Agir }) {
  const { tr } = useTraduction();
  const [minimum, setMinimum] = useState(String(catalogue.minimum || ""));
  const [envoi, setEnvoi] = useState(false);
  const regler = async (ouvert: boolean) => { setEnvoi(true); await agir("/catalogue", { ouvert, minimum: entier(minimum) }, "PUT"); setEnvoi(false); };
  return (
    <div className={bloc}>
      <h2 className="font-bold text-gray-900 dark:text-gray-100">{tr("Vendre à vos confrères")}</h2>
      <p className="text-sm text-gray-700 dark:text-gray-200 mt-1 mb-3">{catalogue.ouvert
        ? tr("Votre catalogue est ouvert. Seuls vos confrères voient vos produits et vos prix de gros, jamais votre stock.")
        : tr("Ouvrez votre catalogue pour recevoir leurs commandes. Seuls vos confrères verront vos produits et vos prix de gros, jamais votre stock.")}</p>
      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{tr("Commande minimum en GNF (facultatif)")}
        <input inputMode="numeric" className={champ} value={minimum} placeholder="0" onChange={e => setMinimum(e.target.value.replace(/\D/g, "").slice(0, 10))} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Bouton plein disabled={envoi} onClick={() => regler(true)}>{catalogue.ouvert ? tr("Enregistrer") : tr("Ouvrir mon catalogue")}</Bouton>
        {catalogue.ouvert && <Bouton disabled={envoi} onClick={() => regler(false)}>{tr("Fermer mon catalogue")}</Bouton>}
      </div>
    </div>
  );
}

type Saisie = "accepter" | "paiement" | "recevoir" | null;

function Fiche({ c, vendeur, agir, appeler }: { c: Commande; vendeur?: boolean; agir: Agir; appeler: Appeler }) {
  const { tr } = useTraduction();
  const [saisie, setSaisie] = useState<Saisie>(null);
  const [montant, setMontant] = useState("");
  const [stock, setStock] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [libelle, couleur] = STATUTS[c.statut];
  const enCours = ["acceptee", "expediee", "recue"].includes(c.statut);
  const reste = c.total - c.recu;

  const faire = async (action: string, corps?: unknown) => {
    setEnvoi(true);
    const r = await agir(`/${c.id}/${action}`, corps);
    setEnvoi(false);
    if (r.code === "STOCK") setStock(r.message || "");
    else { setStock(""); if (r.success) setSaisie(null); }
  };
  const avecRaison = (action: string, question: string) => {
    const raison = window.prompt(question);
    if (raison !== null) void faire(action, { raison });
  };
  const ouvrir = (s: Saisie, valeur = "") => { setSaisie(v => (v === s ? null : s)); setMontant(valeur); setStock(""); };

  return (
    <article className={bloc}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold text-gray-900 dark:text-gray-100 break-words">{c.autre}</p>
          <p className="text-sm text-gray-600 dark:text-gray-300">N° {c.numero} · {new Date(c.date).toLocaleDateString("fr-FR")}</p>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${couleur}`}>{tr(libelle)}</span>
      </div>
      <ul className="my-3 text-sm text-gray-800 dark:text-gray-200 space-y-1">
        {c.articles.map((a, i) => (
          <li key={i} className="flex justify-between gap-3"><span className="break-words min-w-0">{a.quantite} × {a.nom}</span><span className="whitespace-nowrap">{gnf(a.prix * a.quantite)}</span></li>
        ))}
        {c.remise > 0 && <li className="flex justify-between gap-3 text-green-800 dark:text-green-300"><span>{tr("Remise")}</span><span>− {gnf(c.remise)}</span></li>}
        <li className="flex justify-between gap-3 font-bold border-t border-gray-200 dark:border-gray-700 pt-1"><span>{tr("Total")}</span><span>{gnf(c.total)}</span></li>
        {enCours && (reste > 0
          ? <li className="flex justify-between gap-3 font-bold text-amber-800 dark:text-amber-300"><span>{tr("Reste à payer")}</span><span>{gnf(reste)}</span></li>
          : <li className="font-bold text-green-800 dark:text-green-300">{tr("✅ Tout est payé")}</li>)}
      </ul>
      {c.note && <p className="text-sm text-gray-700 dark:text-gray-200 mb-3 break-words">💬 {c.note}</p>}
      {c.raison && <p className="text-sm text-gray-700 dark:text-gray-200 mb-3 break-words">{tr("Raison : {raison}", { raison: c.raison })}</p>}

      <div className="flex flex-wrap gap-2">
        {vendeur && c.statut === "envoyee" && <>
          <Bouton plein disabled={envoi} onClick={() => ouvrir("accepter")}>{tr("Accepter")}</Bouton>
          <Bouton disabled={envoi} onClick={() => avecRaison("refuser", tr("Pourquoi refusez-vous cette commande ? (facultatif)"))}>{tr("Refuser")}</Bouton>
        </>}
        {vendeur && c.statut === "acceptee" && <Bouton plein disabled={envoi} onClick={() => faire("expedier")}>{tr("J'ai envoyé la commande")}</Bouton>}
        {vendeur && enCours && <Bouton disabled={envoi} onClick={() => ouvrir("paiement", c.recu ? String(c.recu) : "")}>{tr("Argent reçu")}</Bouton>}
        {!vendeur && ["acceptee", "expediee"].includes(c.statut) && <Bouton plein disabled={envoi} onClick={() => ouvrir("recevoir")}>{tr("J'ai reçu la commande")}</Bouton>}
        {c.lienId && <Bouton onClick={() => ecrireAuConfrere(c.lienId!)}>{tr("Écrire")}</Bouton>}
        {!vendeur && c.statut === "envoyee" && <Bouton disabled={envoi} onClick={() => { if (window.confirm(tr("Annuler cette commande ?"))) void faire("annuler"); }}>{tr("Annuler")}</Bouton>}
        {vendeur && ["acceptee", "expediee"].includes(c.statut) && <Bouton disabled={envoi} onClick={() => avecRaison("annuler-vente", tr("Pourquoi annulez-vous cette commande ? (facultatif)"))}>{tr("Annuler")}</Bouton>}
      </div>

      {saisie === "accepter" && (
        <div className="mt-3">
          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">{tr("Remise en GNF (facultatif)")}
            <input inputMode="numeric" className={champ} value={montant} placeholder="0" onChange={e => setMontant(e.target.value.replace(/\D/g, "").slice(0, 10))} />
          </label>
          {stock && <Alerte>{stock}</Alerte>}
          <Bouton plein disabled={envoi || entier(montant) >= c.sousTotal} onClick={() => faire("accepter", { remise: entier(montant), quandMeme: !!stock })}>
            {stock ? tr("Accepter quand même") : tr("Confirmer : {montant}", { montant: gnf(Math.max(c.sousTotal - entier(montant), 0)) })}
          </Bouton>
        </div>
      )}
      {saisie === "paiement" && (
        <div className="mt-3">
          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">{tr("Total déjà reçu pour cette commande, en GNF")}
            <input inputMode="numeric" className={champ} value={montant} placeholder="0" onChange={e => setMontant(e.target.value.replace(/\D/g, "").slice(0, 10))} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Bouton plein disabled={envoi || montant === "" || entier(montant) > c.total} onClick={() => faire("paiement", { recu: entier(montant) })}>{tr("Enregistrer")}</Bouton>
            {reste > 0 && <Bouton disabled={envoi} onClick={() => faire("paiement", { recu: c.total })}>{tr("Tout est payé")}</Bouton>}
          </div>
        </div>
      )}
      {saisie === "recevoir" && <Reception c={c} appeler={appeler} envoi={envoi} confirmer={rangement => faire("recevoir", { rangement })} />}
    </article>
  );
}

/** À la réception : dans quel produit de MA gestion va chaque article, et combien (1 carton = 24 pièces). */
function Reception({ c, appeler, envoi, confirmer }: {
  c: Commande; appeler: Appeler; envoi: boolean; confirmer: (r: { article: number; produit: number; quantite: number }[]) => void;
}) {
  const { tr } = useTraduction();
  const [r, setR] = useState<Rangement | null | undefined>(undefined);
  const [erreur, setErreur] = useState("");
  const [lignes, setLignes] = useState(() => c.articles.map(a => ({ produit: 0, quantite: String(a.quantite) })));

  useEffect(() => {
    let fini = false;
    void appeler<{ rangement: Rangement | null }>("GET", `/commandes/${c.id}/rangement`).then(d => {
      if (fini) return;
      if (!d.success) { setErreur(d.message || ECHEC); return; }
      setR(d.rangement);
      if (d.rangement) setLignes(l => l.map((x, i) => ({ ...x, produit: d.rangement!.propose[i] || 0 })));
    });
    return () => { fini = true; };
  }, [appeler, c.id]);

  const changer = (i: number, v: Partial<{ produit: number; quantite: string }>) => setLignes(l => l.map((x, j) => (j === i ? { ...x, ...v } : x)));
  if (erreur) return <Alerte>{tr(erreur)}</Alerte>;
  if (r === undefined) return <p className="text-sm text-gray-500 mt-3">{tr("Chargement…")}</p>;
  const invalide = !!r && lignes.some(l => l.produit && !entier(l.quantite));
  return (
    <div className="mt-3">
      {r && (<>
        <p className="text-sm text-gray-700 dark:text-gray-200 mb-3">{tr("Choisissez où ajouter chaque article dans votre stock. Changez la quantité si vous vendez à la pièce.")}</p>
        {c.articles.map((a, i) => (
          <div key={i} className="mb-4">
            <p className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-1 break-words">{a.quantite} × {a.nom}{a.unite ? ` (${a.unite})` : ""}</p>
            <div className="flex gap-2">
              <select className={champ} value={lignes[i].produit} aria-label={tr("Mon produit pour {nom}", { nom: a.nom })} onChange={e => changer(i, { produit: Number(e.target.value) })}>
                <option value={0}>{tr("Ne pas ajouter au stock")}</option>
                {r.produits.map(p => <option key={p.id} value={p.id}>{p.nom}{p.unite ? ` (${p.unite})` : ""}</option>)}
              </select>
              {lignes[i].produit > 0 && <input inputMode="numeric" className={`${champ} !w-24 text-center`} aria-label={tr("Quantité de {nom}", { nom: a.nom })} value={lignes[i].quantite}
                onChange={e => changer(i, { quantite: e.target.value.replace(/\D/g, "").slice(0, 7) })} />}
            </div>
          </div>
        ))}
      </>)}
      <Bouton plein disabled={envoi || invalide} onClick={() => confirmer(r ? lignes.flatMap((l, i) => (l.produit ? [{ article: i, produit: l.produit, quantite: entier(l.quantite) }] : [])) : [])}>
        {tr("Confirmer la réception")}
      </Bouton>
    </div>
  );
}
