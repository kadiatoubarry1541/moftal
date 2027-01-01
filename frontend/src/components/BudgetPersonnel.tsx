import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useMemo, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";
const API = `${API_BASE}/api/budget-personnel`;

interface Part { cle: string; icone: string; nom: string; pourcentage: number; intouchable: boolean }
interface Plan { revenu: number; devise: string; parts: Part[]; enregistre: boolean }
interface Mouvement { id: string; part: string; type: "depot" | "retrait"; montant: number; libelle: string | null; createdAt: string }
interface Etat { plan: Plan; soldes: Record<string, number>; mouvements: Mouvement[] }

const DEVISES = ["GNF", "XOF", "XAF", "EUR", "USD"];
const PARTS_MAX = 10;
const MOIS_DE_RESERVE = 6;

/** Même modèle que le serveur (budgetPersonnel.js) : remis si la personne le demande. */
const MODELE_CONSEILLE: Part[] = [
  { cle: "quotidien", icone: "🍲", nom: "Vie de chaque jour", pourcentage: 50, intouchable: false },
  { cle: "reserve", icone: "🛟", nom: "Réserve en cas de besoin", pourcentage: 10, intouchable: false },
  { cle: "sante", icone: "🏥", nom: "Santé", pourcentage: 5, intouchable: false },
  { cle: "construire", icone: "🏠", nom: "Construire (maison, terrain, commerce)", pourcentage: 15, intouchable: true },
  { cle: "vieillesse", icone: "🌅", nom: "Ma vieillesse", pourcentage: 10, intouchable: true },
  { cle: "famille", icone: "🤝", nom: "Famille, entraide et aumône", pourcentage: 5, intouchable: false },
  { cle: "evenements", icone: "🎉", nom: "Grands moments de l'année", pourcentage: 5, intouchable: false },
];

/** Ce que contient chaque part du modèle conseillé. */
const EXPLICATIONS: Record<string, string> = {
  quotidien: "Nourriture, loyer, transport, factures, école des enfants.",
  reserve: trHors("Pour un imprévu : perte de travail, réparation, accident. Objectif : {a} mois de vie de côté.", { a: MOIS_DE_RESERVE }),
  sante: "Consultations, médicaments, hospitalisation : pour vous soigner sans vous endetter.",
  construire: "On n'y touche jamais pour vivre : terrain, maison, commerce, ce qui rapporte ou garde sa valeur.",
  vieillesse: "Pour avoir encore des revenus le jour où vous ne pourrez plus travailler.",
  famille: "Aider vos parents et vos proches, l'aumône : on donne sans se mettre en difficulté.",
  evenements: "Fêtes, rentrée scolaire, mariages, baptêmes : préparés à l'avance, sans dette.",
};

const CONSEILS: { titre: string; texte: string }[] = [
  { titre: "Payez-vous d'abord", texte: "Dès que l'argent arrive, répartissez-le dans vos parts, puis vivez avec la part « Vie de chaque jour ». Ce qui reste à la fin du mois ne se met presque jamais de côté." },
  { titre: "La réserve avant tout", texte: trHors("Remplissez d'abord la réserve : au moins 3 mois de dépenses, l'idéal {a} mois. Une fois pleine, versez sa part dans « Construire ».", { a: MOIS_DE_RESERVE }) },
  { titre: "Construire ce qui rapporte", texte: "Terrain, maison à louer, boutique, bétail, outils de travail : achetez ce qui garde sa valeur ou vous rapporte chaque mois. Une maison louée, c'est un revenu pour toute la vie." },
  { titre: "Penser à la vieillesse tôt", texte: "Mettre un peu dès 25 ans vaut bien plus que beaucoup à 50 ans. Le but : à 60 ans, avoir des revenus qui arrivent sans travailler (loyers, commerce tenu par d'autres, épargne)." },
  { titre: "Plusieurs sources de revenus", texte: "Ne dépendez pas d'un seul revenu : une petite activité à côté, un loyer, un commerce. Si l'un s'arrête, les autres vous portent." },
  { titre: "Quand le revenu augmente", texte: "Augmentez d'abord « Construire » et « Ma vieillesse », pas les dépenses. Vivre un peu en dessous de ses moyens, c'est ne jamais souffrir." },
  { titre: "Revenu qui change chaque mois", texte: "Commerçant, agriculteur, travail à la tâche : vivez sur un petit mois, pas sur un bon mois. Les bons mois remplissent la réserve." },
  { titre: "Les dettes", texte: "N'empruntez pas pour manger ou faire la fête. Empruntez seulement pour un projet qui rapporte plus qu'il ne coûte." },
  { titre: "Aider sans se ruiner", texte: "Fixez à l'avance ce que vous donnez à la famille et en aumône. Ainsi vous aidez chaque mois, sans toucher à votre avenir." },
  { titre: "Revoir son budget", texte: "Chaque mois, regardez vos parts : ce qui a manqué, ce qui a débordé. Ajustez les pourcentages, le total reste toujours 100 %." },
];

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });
const chiffres = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;
const formater = (n: number) => new Intl.NumberFormat("fr-FR").format(Math.round(n));
const dateCourte = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(localeDate(), { day: "numeric", month: "short", year: "numeric" });
};

/** Même calcul que le serveur : les arrondis vont à la première part. */
function repartir(montant: number, parts: Part[]) {
  const lignes = parts.map((p) => ({ part: p, montant: Math.floor((montant * p.pourcentage) / 100) }));
  const reste = montant - lignes.reduce((s, l) => s + l.montant, 0);
  const premiere = lignes.find((l) => l.part.pourcentage > 0) || lignes[0];
  if (premiere) premiere.montant += reste;
  return lignes;
}

const ICONES_LIBRES = ["💼", "🎓", "🚗", "🕌", "🐄", "🌾", "📱", "✈️", "🧒", "💍"];

type Action = { part: Part; type: "depot" | "retrait" };

/**
 * Mon budget personnel 🔒 : chaque revenu partagé en parts (vie de chaque
 * jour, réserve, santé, construire, vieillesse…). Visible uniquement par son
 * auteur, enregistré en base (/api/budget-personnel).
 */
export default function BudgetPersonnel() {
  const { tr } = useTraduction()
  const [etat, setEtat] = useState<Etat | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [brouillon, setBrouillon] = useState<{ revenu: string; devise: string; parts: Part[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [recu, setRecu] = useState({ montant: "", libelle: "" });
  const [action, setAction] = useState<Action | null>(null);
  const [saisie, setSaisie] = useState({ montant: "", libelle: "", confirme: false });
  const [conseils, setConseils] = useState(false);

  const appliquer = (data: Etat & { success?: boolean }) => {
    setEtat({ plan: data.plan, soldes: data.soldes || {}, mouvements: data.mouvements || [] });
    if (!data.plan.enregistre) {
      setBrouillon((b) => b || { revenu: "", devise: data.plan.devise || "GNF", parts: data.plan.parts });
    }
  };

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch(API, { headers: entetes() });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) appliquer(data);
      else setErreur(trHors(data.message || "Impossible de charger votre budget."));
    } catch {
      setErreur(tr("Impossible de charger votre budget : vérifiez votre connexion."));
    } finally {
      setChargement(false);
    }
  }, [tr]);

  useEffect(() => { charger(); }, [charger]);

  /** Envoi au serveur ; l'écran ne change que si le serveur a bien enregistré. */
  const envoyer = async (methode: string, chemin: string, corps?: unknown) => {
    setEnvoi(true);
    try {
      const res = await fetch(API + chemin, { method: methode, headers: entetes(), body: corps ? JSON.stringify(corps) : undefined });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) { appliquer(data); return true; }
      alert(trHors(data.message || "L'enregistrement a échoué. Réessayez."));
    } catch {
      alert(tr("L'enregistrement a échoué : vérifiez votre connexion."));
    } finally {
      setEnvoi(false);
    }
    return false;
  };

  const plan = etat?.plan;
  const devise = plan?.devise || "GNF";
  const argent = (n: number) => `${formater(n)} ${devise}`;
  const soldes = etat?.soldes || {};
  const totalDeCote = Object.values(soldes).reduce((s, v) => s + v, 0);
  const apercu = useMemo(
    () => (plan && chiffres(recu.montant) > 0 ? repartir(chiffres(recu.montant), plan.parts) : []),
    [plan, recu.montant]
  );

  // ── Modification des parts ────────────────────────────────────────────────
  const totalBrouillon = brouillon ? brouillon.parts.reduce((s, p) => s + p.pourcentage, 0) : 0;
  const changerPart = (cle: string, champs: Partial<Part>) =>
    setBrouillon((b) => b && { ...b, parts: b.parts.map((p) => (p.cle === cle ? { ...p, ...champs } : p)) });
  const ajouterPart = () =>
    setBrouillon((b) => {
      if (!b || b.parts.length >= PARTS_MAX) return b;
      const icone = ICONES_LIBRES[b.parts.length % ICONES_LIBRES.length];
      return { ...b, parts: [...b.parts, { cle: `p_${Date.now().toString(36)}`, icone, nom: "", pourcentage: 0, intouchable: false }] };
    });
  const retirerPart = (part: Part) => {
    if ((soldes[part.cle] || 0) > 0) {
      alert(trHors("« {nom} » contient encore {montant}. Retirez cet argent avant de supprimer la part.", { nom: trHors(part.nom), montant: argent(soldes[part.cle]) }));
      return;
    }
    setBrouillon((b) => b && { ...b, parts: b.parts.filter((p) => p.cle !== part.cle) });
  };
  const enregistrerPlan = async () => {
    if (!brouillon) return;
    if (brouillon.parts.some((p) => !p.nom.trim())) { alert(tr("Donnez un nom à chaque part.")); return; }
    if (totalBrouillon !== 100) { alert(trHors("Le total doit faire 100 % (il fait {n} %).", { n: totalBrouillon })); return; }
    const ok = await envoyer("PUT", "", { revenu: chiffres(brouillon.revenu), devise: brouillon.devise, parts: brouillon.parts });
    if (ok) setBrouillon(null);
  };

  // ── Argent reçu, mis, retiré ──────────────────────────────────────────────
  const repartirRecu = async () => {
    const montant = chiffres(recu.montant);
    if (!montant) return;
    if (await envoyer("POST", "/repartir", { montant, libelle: recu.libelle.trim() })) setRecu({ montant: "", libelle: "" });
  };
  const ouvrirAction = (part: Part, type: Action["type"]) => { setAction({ part, type }); setSaisie({ montant: "", libelle: "", confirme: false }); };
  const validerAction = async () => {
    if (!action) return;
    const montant = chiffres(saisie.montant);
    if (!montant) return;
    const ok = await envoyer("POST", "/mouvements", {
      part: action.part.cle, type: action.type, montant, libelle: saisie.libelle.trim(), confirmeIntouchable: saisie.confirme,
    });
    if (ok) setAction(null);
  };
  const annulerMouvement = async (m: Mouvement) => {
    if (!confirm(tr("Annuler ce mouvement ? Il sera effacé de votre historique."))) return;
    await envoyer("DELETE", `/mouvements/${encodeURIComponent(m.id)}`);
  };

  if (chargement) return <p className="p-8 text-center text-emerald-600">{tr("Chargement de votre budget…")}</p>;
  if (erreur || !plan) {
    return (
      <div className="p-8 text-center">
        <p className="text-red-600 text-sm mb-3">{erreur || "Impossible de charger votre budget."}</p>
        <button type="button" onClick={charger} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{tr("Réessayer")}</button>
      </div>
    );
  }

  const nomPart = (cle: string) => plan.parts.find((p) => p.cle === cle);
  const quotidien = plan.parts.find((p) => p.cle === "quotidien");
  const objectifReserve = quotidien && plan.revenu ? (plan.revenu * quotidien.pourcentage / 100) * MOIS_DE_RESERVE : 0;

  return (
    <div className="max-w-3xl mx-auto p-3 space-y-4">
      {/* ════ Modification des parts (ou première ouverture) ════ */}
      {brouillon ? (
        <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50 dark:bg-emerald-900/30">
            <p className="font-bold text-emerald-800 dark:text-emerald-200">
              {plan.enregistre ? tr("✏️ Modifier mes parts") : tr("💰 Partagez votre revenu")}
            </p>
            <p className="text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              {tr("Chaque argent qui entre est partagé en parts. Voici un modèle conseillé : changez les noms et les pourcentages comme vous voulez, le total doit faire 100 %.")}
            </p>
          </div>

          <div className="p-4 space-y-4">
            <div className="flex gap-2">
              <label className="flex-1 min-w-0">
                <span className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">{tr("Mon revenu par mois (environ)")}</span>
                <input type="text" inputMode="numeric" value={brouillon.revenu ? formater(chiffres(brouillon.revenu)) : ""}
                  onChange={(e) => setBrouillon({ ...brouillon, revenu: e.target.value })} placeholder="Ex. 2 000 000"
                  className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
              </label>
              <label className="w-24 shrink-0">
                <span className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">{tr("Monnaie")}</span>
                <select value={brouillon.devise} onChange={(e) => setBrouillon({ ...brouillon, devise: e.target.value })}
                  className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-2 py-2 text-sm">
                  {DEVISES.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
            </div>

            <ul className="space-y-3">
              {brouillon.parts.map((p) => (
                <li key={p.cle} className="rounded-xl border border-gray-100 dark:border-gray-700 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl shrink-0">{p.icone}</span>
                    <input type="text" value={p.nom} maxLength={60} placeholder={tr("Nom de la part")}
                      onChange={(e) => changerPart(p.cle, { nom: e.target.value })}
                      className="min-w-0 flex-1 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-2 py-1.5 text-sm font-semibold" />
                    <button type="button" onClick={() => retirerPart(p)} aria-label={tr("Supprimer la part")}
                      className="w-8 h-8 shrink-0 rounded-full text-gray-500 hover:bg-red-50 dark:hover:bg-red-900/30">🗑️</button>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <div className="inline-flex items-center rounded-full border border-gray-200 dark:border-gray-600 overflow-hidden shrink-0">
                      <button type="button" onClick={() => changerPart(p.cle, { pourcentage: Math.max(0, p.pourcentage - 1) })}
                        className="w-9 h-9 text-lg font-bold text-gray-600 dark:text-gray-300">−</button>
                      <input type="text" inputMode="numeric" value={p.pourcentage} aria-label={tr("Pourcentage")}
                        onChange={(e) => changerPart(p.cle, { pourcentage: Math.min(100, chiffres(e.target.value)) })}
                        className="w-10 text-center text-sm font-bold bg-transparent dark:text-white" />
                      <button type="button" onClick={() => changerPart(p.cle, { pourcentage: Math.min(100, p.pourcentage + 1) })}
                        className="w-9 h-9 text-lg font-bold text-emerald-600">+</button>
                    </div>
                    <span className="text-sm font-semibold text-gray-500">%</span>
                    {chiffres(brouillon.revenu) > 0 && (
                      <span className="ml-auto text-xs text-gray-500 dark:text-gray-400 text-right">
                        {formater(chiffres(brouillon.revenu) * p.pourcentage / 100)} {brouillon.devise}{" "}{tr("/ mois")}
                      </span>
                    )}
                  </div>
                  <label className="flex items-center gap-2 mt-2 text-xs text-gray-600 dark:text-gray-300">
                    <input type="checkbox" checked={p.intouchable} onChange={(e) => changerPart(p.cle, { intouchable: e.target.checked })}
                      className="h-4 w-4 accent-emerald-600" />
                    {tr("🔒 À ne jamais toucher pour vivre")}
                  </label>
                  {EXPLICATIONS[p.cle] && <p className="text-[11px] text-gray-400 mt-1">{EXPLICATIONS[p.cle]}</p>}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-2">
              {brouillon.parts.length < PARTS_MAX && (
                <button type="button" onClick={ajouterPart}
                  className="px-3 py-2 rounded-xl border border-emerald-200 text-emerald-700 dark:text-emerald-300 text-sm font-semibold">{tr("＋ Ajouter une part")}</button>
              )}
              <button type="button"
                onClick={() => setBrouillon({ ...brouillon, parts: [...MODELE_CONSEILLE, ...brouillon.parts.filter((p) => (soldes[p.cle] || 0) > 0 && !MODELE_CONSEILLE.some((m) => m.cle === p.cle)).map((p) => ({ ...p, pourcentage: 0 }))] })}
                className="px-3 py-2 rounded-xl border border-gray-200 text-gray-600 dark:text-gray-300 text-sm font-semibold">{tr("↺ Modèle conseillé")}</button>
            </div>

            <div className={`flex items-center justify-between rounded-xl px-4 py-3 font-bold ${
              totalBrouillon === 100 ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200" : "bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"}`}>
              <span>{tr("Total")}</span>
              <span>{totalBrouillon} % {totalBrouillon === 100 ? "✓" : totalBrouillon < 100 ? `(il manque ${100 - totalBrouillon} %)` : `(${totalBrouillon - 100} % de trop)`}</span>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={enregistrerPlan} disabled={envoi || totalBrouillon !== 100}
                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50">
                {envoi ? tr("Enregistrement…") : tr("Enregistrer mon budget")}
              </button>
              {plan.enregistre && (
                <button type="button" onClick={() => setBrouillon(null)}
                  className="px-4 py-3 rounded-xl border border-gray-200 text-gray-600 dark:text-gray-300 font-semibold">{tr("Annuler")}</button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* ════ Résumé ════ */}
          <section className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-4 shadow-sm">
            <p className="text-xs text-emerald-100">{tr("Tout mon argent mis de côté")}</p>
            <p className="text-3xl font-extrabold mt-0.5">{argent(totalDeCote)}</p>
            {plan.revenu > 0 && <p className="text-xs text-emerald-100 mt-1">{tr("Revenu prévu :")}{" "}{argent(plan.revenu)}{" "}{tr("par mois")}</p>}
          </section>

          {/* ════ J'ai reçu de l'argent ════ */}
          <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-gray-800 shadow-sm p-4 space-y-3">
            <div>
              <p className="font-bold text-gray-900 dark:text-white">{tr("💵 J'ai reçu de l'argent")}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{tr("Salaire, vente, paiement… il est partagé tout de suite dans vos parts.")}</p>
            </div>
            <div className="flex gap-2">
              <input type="text" inputMode="numeric" value={recu.montant ? formater(chiffres(recu.montant)) : ""} placeholder={trHors("Montant en {a}", { a: devise })}
                onChange={(e) => setRecu({ ...recu, montant: e.target.value })}
                className="min-w-0 flex-1 rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
              <input type="text" value={recu.libelle} maxLength={200} placeholder={tr("D'où ? (facultatif)")}
                onChange={(e) => setRecu({ ...recu, libelle: e.target.value })}
                className="min-w-0 flex-1 rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
            </div>
            {apercu.length > 0 && (
              <ul className="rounded-xl bg-gray-50 dark:bg-gray-900/50 divide-y divide-gray-100 dark:divide-gray-700 text-sm">
                {apercu.filter((l) => l.montant > 0).map((l) => (
                  <li key={l.part.cle} className="flex items-center gap-2 px-3 py-2">
                    <span>{l.part.icone}</span>
                    <span className="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-200">{tr(l.part.nom)}</span>
                    <span className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{argent(l.montant)}</span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={repartirRecu} disabled={envoi || !chiffres(recu.montant)}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50">
              {envoi ? tr("Enregistrement…") : tr("Répartir dans mes parts")}
            </button>
          </section>

          {/* ════ Mes parts ════ */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="font-bold text-gray-900 dark:text-white">{tr("Mes parts")}</p>
              <button type="button" onClick={() => setBrouillon({ revenu: plan.revenu ? String(plan.revenu) : "", devise: plan.devise, parts: plan.parts })}
                className="text-sm font-semibold text-emerald-600">{tr("✏️ Modifier")}</button>
            </div>
            {plan.parts.map((p) => {
              const solde = soldes[p.cle] || 0;
              const progression = p.cle === "reserve" && objectifReserve > 0 ? Math.min(100, (solde / objectifReserve) * 100) : null;
              return (
                <div key={p.cle} className="rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-3">
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center text-2xl shrink-0">{p.icone}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-gray-900 dark:text-white">{tr(p.nom)}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {p.pourcentage} %{plan.revenu > 0 ? ` ${trHors("· {a} / mois", { a: argent(plan.revenu * p.pourcentage / 100) })}` : ""}
                      </p>
                      {p.intouchable && (
                        <span className="inline-block mt-1 text-[11px] font-semibold text-amber-800 bg-amber-100 dark:bg-amber-900/40 dark:text-amber-200 rounded-full px-2 py-0.5">{tr("🔒 À ne jamais toucher")}</span>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] text-gray-400">{tr("De côté")}</p>
                      <p className="font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">{argent(solde)}</p>
                    </div>
                  </div>
                  {progression !== null && (
                    <div className="mt-2">
                      <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                        <div className="h-full bg-emerald-500" style={{ width: `${progression}%` }} />
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                        {tr("Objectif :")}{" "}{MOIS_DE_RESERVE}{" "}{tr("mois de vie =")}{" "}{argent(objectifReserve)} ({Math.floor(progression)} %)
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" onClick={() => ouvrirAction(p, "depot")}
                      className="flex-1 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-200 text-sm font-semibold">{tr("＋ Mettre")}</button>
                    <button type="button" onClick={() => ouvrirAction(p, "retrait")} disabled={solde <= 0}
                      className="flex-1 py-2 rounded-xl bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-semibold disabled:opacity-40">{tr("－ Retirer")}</button>
                  </div>
                </div>
              );
            })}
          </section>

          {/* ════ Historique ════ */}
          <section className="rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
            <p className="px-4 py-3 font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-gray-700">{tr("🧾 Mes mouvements")}</p>
            {etat.mouvements.length === 0 ? (
              <p className="px-4 py-4 text-sm text-gray-400">{tr("Aucun mouvement pour l'instant.")}</p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {etat.mouvements.map((m) => {
                  const part = nomPart(m.part);
                  return (
                    <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="text-xl shrink-0">{part?.icone || "💼"}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-gray-800 dark:text-gray-100 truncate">{part?.nom || "Part supprimée"}</p>
                        <p className="text-[11px] text-gray-400 truncate">{dateCourte(m.createdAt)}{m.libelle ? ` · ${m.libelle}` : ""}</p>
                      </div>
                      <span className={`text-sm font-bold whitespace-nowrap ${m.type === "depot" ? "text-emerald-600" : "text-red-600"}`}>
                        {m.type === "depot" ? "+" : "−"}{argent(m.montant)}
                      </span>
                      <button type="button" onClick={() => annulerMouvement(m)} disabled={envoi} aria-label={tr("Annuler ce mouvement")}
                        className="w-7 h-7 shrink-0 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">✕</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {/* ════ Conseils ════ */}
      <section className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-900/20 overflow-hidden">
        <button type="button" onClick={() => setConseils(!conseils)} className="w-full flex items-center gap-2 px-4 py-3 text-left">
          <span className="text-xl">💡</span>
          <span className="flex-1 font-bold text-amber-900 dark:text-amber-200">{tr("Conseils pour ne jamais manquer")}</span>
          <span className="text-amber-700">{conseils ? "▲" : "▼"}</span>
        </button>
        {conseils && (
          <ul className="px-4 pb-4 space-y-3">
            {CONSEILS.map((c) => (
              <li key={c.titre}>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{tr(c.titre)}</p>
                <p className="text-sm text-amber-900/80 dark:text-amber-100/80">{tr(c.texte)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ════ Mettre / retirer ════ */}
      {action && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={() => !envoi && setAction(null)}>
          <form className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-800 p-4 space-y-3 shadow-xl"
            onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); validerAction(); }}>
            <p className="font-bold text-gray-900 dark:text-white">
              {action.part.icone} {action.type === "depot" ? tr("Mettre dans") : tr("Retirer de")} « {tr(action.part.nom)} »
            </p>
            {action.type === "retrait" && (
              <p className="text-xs text-gray-500">{tr("Disponible :")}{" "}{argent(soldes[action.part.cle] || 0)}</p>
            )}
            <input type="text" inputMode="numeric" autoFocus value={saisie.montant ? formater(chiffres(saisie.montant)) : ""}
              onChange={(e) => setSaisie({ ...saisie, montant: e.target.value })} placeholder={trHors("Montant en {a}", { a: devise })}
              className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
            <input type="text" value={saisie.libelle} maxLength={200} onChange={(e) => setSaisie({ ...saisie, libelle: e.target.value })}
              placeholder={action.type === "depot" ? tr("D'où vient cet argent ? (facultatif)") : tr("Pour quoi ? (facultatif)")}
              className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
            {action.type === "retrait" && action.part.intouchable && (
              <div className="rounded-xl bg-red-50 dark:bg-red-900/30 p-3 space-y-2">
                <p className="text-sm text-red-800 dark:text-red-200 font-semibold">{tr("⚠️ Vous aviez décidé de ne jamais toucher à cette part.")}</p>
                <p className="text-xs text-red-700 dark:text-red-300">{tr("Utilisez-la seulement pour ce qu'elle prévoit, jamais pour les dépenses de tous les jours.")}</p>
                <label className="flex items-center gap-2 text-sm text-red-800 dark:text-red-200">
                  <input type="checkbox" checked={saisie.confirme} onChange={(e) => setSaisie({ ...saisie, confirme: e.target.checked })}
                    className="h-4 w-4 accent-red-600" />
                  {tr("Je confirme : c'est pour son vrai but")}
                </label>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit"
                disabled={envoi || !chiffres(saisie.montant) || (action.type === "retrait" && action.part.intouchable && !saisie.confirme)}
                className={`flex-1 py-3 rounded-xl text-white font-semibold disabled:opacity-50 ${action.type === "depot" ? "bg-emerald-600" : "bg-red-600"}`}>
                {envoi ? tr("Enregistrement…") : action.type === "depot" ? tr("Mettre") : tr("Retirer")}
              </button>
              <button type="button" onClick={() => setAction(null)} disabled={envoi}
                className="px-4 py-3 rounded-xl border border-gray-200 text-gray-600 dark:text-gray-300 font-semibold">{tr("Annuler")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
