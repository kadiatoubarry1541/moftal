import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import BoutonRetour from "../components/BoutonRetour";
import { Bouton, Catalogue, Commandes, Section } from "../components/CommandesConfreres";
import LogoEtablissement from "../components/LogoEtablissement";
import { ADMIN_SERVICES, getTypeInfo } from "../components/espaceProTypes";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";
import { ecrireAuConfrere } from "../utils/ecrirePro";

// « Mes confrères » : mise en relation entre établissements, pour toutes les
// formules. On ne montre que nom, logo, métier et ville ; on ne s'écrit qu'après
// l'accord des deux (règles vérifiées par le serveur : backend/src/services/confreres.js).

const API = (config.API_BASE_URL || "").replace(/\/api\/?$/, "");

interface Etablissement { id: string; nom: string; type: string; ville: string; pays: string; logo: string | null }
interface Lien extends Etablissement { lienId: string; catalogue?: boolean }
interface Trouve extends Etablissement { lienId: string | null; etat: "confrere" | "recue" | "envoyee" | null }
interface Reseau {
  compte: { id: string; nom: string; type: string; ville: string };
  visible: boolean;
  commandesAVoir: number;
  confreres: Lien[]; recues: Lien[]; envoyees: Lien[]; bloques: Lien[];
}
interface Reponse { success?: boolean; message?: string; code?: string; enAttente?: number }

// Métiers du même secteur : un médecin trouve aussi les cliniques, une boutique les grossistes
const SECTEURS = [
  ["clinic", "health_worker"],
  ["commerce", "vendor", "supplier", "producer", "moftal_vendor"],
  ["school", "madrasa"],
  ["lawyer", "legal_advisor"],
];
const secteurDe = (type: string) => (SECTEURS.find(s => s.includes(type)) || [type]).join(",");
const metier = (type: string) => (type === "moftal_vendor" ? "Vendeur / Détaillant" : type === "mosque" ? "Mosquée" : getTypeInfo(type).label);

type Onglet = "confreres" | "chercher" | "commandes" | "protection";

export default function Confreres() {
  const { tr } = useTraduction();
  const navigate = useNavigate();
  const { id = "" } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const [reseau, setReseau] = useState<Reseau | null>(null);
  const [refus, setRefus] = useState<Reponse | null>(null);
  const [onglet, setOnglet] = useState<Onglet>(params.get("onglet") === "commandes" ? "commandes" : "confreres");
  const [catalogue, setCatalogue] = useState("");
  const [info, setInfo] = useState<{ texte: string; erreur?: boolean } | null>(null);
  const [enCours, setEnCours] = useState("");

  const appeler = useCallback(async <T,>(methode: string, chemin = "", corps?: unknown): Promise<T & Reponse> => {
    try {
      const r = await fetch(`${API}/api/confreres/${id}${chemin}`, {
        method: methode,
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
        body: corps ? JSON.stringify(corps) : undefined,
      });
      return await r.json();
    } catch {
      return { success: false, message: "Erreur de connexion. Vérifiez internet puis réessayez." } as T & Reponse;
    }
  }, [id]);

  const charger = useCallback(async () => {
    const d = await appeler<Reseau>("GET");
    if (d.success) { setReseau(d); setRefus(null); } else setRefus(d);
  }, [appeler]);
  useEffect(() => { setReseau(null); setRefus(null); void charger(); }, [charger]);

  const agir = async (lienId: string, action: string, succes?: string, corps?: unknown) => {
    setEnCours(lienId); setInfo(null);
    const d = await appeler("POST", `/liens/${lienId}/${action}`, corps);
    if (!d.success) setInfo({ texte: tr(d.message || "L'action n'a pas été enregistrée. Réessayez."), erreur: true });
    else if (succes) setInfo({ texte: succes });
    await charger();
    setEnCours("");
  };
  const confirmer = (question: string, faire: () => void) => { if (window.confirm(question)) faire(); };

  const couleur = reseau ? getTypeInfo(reseau.compte.type).color : "#1a8f1a";

  if (!reseau) return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 px-4 py-4">
      <div className="max-w-xl mx-auto">
        <BoutonRetour secours="/mes-comptes-pro" />
        {!refus ? <p className="text-center text-gray-500 py-16">{tr("Chargement…")}</p> : (
          <div role="alert" className="mt-6 bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 text-center">
            {refus.code === "IMPAYE" && !!refus.enAttente && (
              <p className="font-bold text-gray-900 dark:text-gray-100 mb-2">🔒 {tr("{n} demande(s) de confrères vous attendent.", { n: refus.enAttente })}</p>
            )}
            <p className="text-sm text-gray-700 dark:text-gray-300">{tr(refus.message || "Le réseau ne s'ouvre pas. Réessayez.")}</p>
            <button onClick={() => (refus.code === "IMPAYE" ? navigate("/mes-comptes-pro") : void charger())}
              className="mt-4 min-h-[44px] px-5 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-sm">
              {refus.code === "IMPAYE" ? tr("Régler maintenant") : tr("Réessayer")}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const onglets: { cle: Onglet; titre: string; nb?: number }[] = [
    { cle: "confreres", titre: tr("Confrères"), nb: reseau.recues.length },
    { cle: "chercher", titre: tr("Chercher") },
    { cle: "commandes", titre: tr("Commandes"), nb: reseau.commandesAVoir },
    { cle: "protection", titre: tr("Protection") },
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-28">
      <div style={{ background: couleur }} className="text-white px-2 py-3">
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          <BoutonRetour forme="fleche" secours="/mes-comptes-pro" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight">🤝 {tr("Mes confrères")}</h1>
            <p className="text-sm text-white/90 truncate">{reseau.compte.nom}</p>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div role="tablist" className="max-w-3xl mx-auto flex overflow-x-auto">
          {onglets.map(o => (
            <button key={o.cle} role="tab" aria-selected={onglet === o.cle} onClick={() => { setOnglet(o.cle); setCatalogue(""); setInfo(null); }}
              style={onglet === o.cle ? { borderColor: couleur } : undefined}
              className={`flex-1 min-h-[48px] px-1 text-[13px] sm:text-sm whitespace-nowrap font-semibold border-b-[3px] ${onglet === o.cle ? "text-gray-900 dark:text-gray-100" : "border-transparent text-gray-500 dark:text-gray-400"}`}>
              {o.titre}
              {!!o.nb && <span className="ml-1.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-xs font-bold">{o.nb}</span>}
            </button>
          ))}
        </div>
      </div>

      <main className="max-w-3xl mx-auto px-4 py-4">
        {info && (
          <p role="status" className={`mb-4 px-4 py-3 rounded-xl text-sm font-medium ${info.erreur ? "bg-red-50 text-red-800" : "bg-green-50 text-green-900"}`}>{info.texte}</p>
        )}

        {onglet === "confreres" && catalogue && (
          <Catalogue lienId={catalogue} appeler={appeler} fermer={() => setCatalogue("")}
            envoyee={() => { setCatalogue(""); setOnglet("commandes"); setInfo({ texte: tr("Commande envoyée. Vous serez prévenu de la réponse.") }); }} />
        )}
        {onglet === "confreres" && !catalogue && (<>
          {reseau.recues.length > 0 && (
            <Section titre={tr("Demandes reçues")}>
              {reseau.recues.map(e => (
                <Carte key={e.lienId} e={e}>
                  <Bouton plein disabled={!!enCours} onClick={() => agir(e.lienId, "accepter", tr("{nom} est maintenant votre confrère. Vous pouvez vous écrire.", { nom: e.nom }))}>{tr("Accepter")}</Bouton>
                  <Bouton disabled={!!enCours} onClick={() => agir(e.lienId, "refuser")}>{tr("Refuser")}</Bouton>
                  <PlusActions e={e} agir={agir} confirmer={confirmer} />
                </Carte>
              ))}
            </Section>
          )}
          {reseau.confreres.length > 0 && (
            <Section titre={tr("Mes confrères ({n})", { n: reseau.confreres.length })}>
              {reseau.confreres.map(e => (
                <Carte key={e.lienId} e={e}>
                  {e.catalogue && <Bouton plein onClick={() => { setInfo(null); setCatalogue(e.lienId); }}>{tr("Commander")}</Bouton>}
                  <Bouton plein={!e.catalogue} onClick={() => ecrireAuConfrere(e.lienId)}>{tr("Écrire")}</Bouton>
                  <PlusActions e={e} agir={agir} confirmer={confirmer} confrere />
                </Carte>
              ))}
            </Section>
          )}
          {reseau.envoyees.length > 0 && (
            <Section titre={tr("Demandes envoyées")}>
              {reseau.envoyees.map(e => (
                <Carte key={e.lienId} e={e}>
                  <span className="text-sm text-gray-600 dark:text-gray-300">{tr("En attente de réponse")}</span>
                  <Bouton disabled={!!enCours} onClick={() => agir(e.lienId, "annuler")}>{tr("Annuler")}</Bouton>
                </Carte>
              ))}
            </Section>
          )}
          {!reseau.recues.length && !reseau.confreres.length && !reseau.envoyees.length && (
            <div className="text-center py-12">
              <p className="font-bold text-lg text-gray-900 dark:text-gray-100">{tr("Vous n'avez pas encore de confrère")}</p>
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 mb-5">{tr("Cherchez un établissement de votre métier et envoyez-lui une demande.")}</p>
              <Bouton plein onClick={() => setOnglet("chercher")}>{tr("Chercher un confrère")}</Bouton>
            </div>
          )}
        </>)}

        {onglet === "chercher" && (
          <Recherche monType={reseau.compte.type} appeler={appeler} apres={charger}
            voirDemandes={() => setOnglet("confreres")} dire={(texte, erreur) => setInfo({ texte, erreur })} />
        )}

        {onglet === "commandes" && <Commandes appeler={appeler} apres={charger} />}

        {onglet === "protection" && (
          <Protection reseau={reseau} enCours={!!enCours} agir={agir} changer={async (visible) => {
            setInfo(null);
            const d = await appeler("PUT", "/visibilite", { visible });
            if (!d.success) setInfo({ texte: tr(d.message || "L'action n'a pas été enregistrée. Réessayez."), erreur: true });
            await charger();
          }} />
        )}
      </main>
    </div>
  );
}

function Carte({ e, children }: { e: Etablissement; children?: React.ReactNode }) {
  const { tr } = useTraduction();
  return (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-3 flex flex-wrap items-center gap-3">
      <span className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 border border-gray-200"><LogoEtablissement src={e.logo} name={e.nom} type={e.type} /></span>
      <div className="flex-1 min-w-[150px]">
        <p className="font-bold text-gray-900 dark:text-gray-100 leading-tight break-words">{e.nom}</p>
        <p className="text-sm text-gray-600 dark:text-gray-300">{tr(metier(e.type))}{e.ville ? ` · ${e.ville}` : ""}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** Retirer, bloquer, signaler : derrière « ⋯ », pour ne pas y toucher par erreur. */
function PlusActions({ e, agir, confirmer, confrere }: {
  e: Lien; confrere?: boolean;
  agir: (lienId: string, action: string, succes?: string, corps?: unknown) => void;
  confirmer: (question: string, faire: () => void) => void;
}) {
  const { tr } = useTraduction();
  const [ouvert, setOuvert] = useState(false);
  const signaler = () => {
    const motif = window.prompt(tr("Que se passe-t-il avec {nom} ? L'administrateur de Moftal lira votre message.", { nom: e.nom }))?.trim();
    if (motif) agir(e.lienId, "signaler", tr("Merci. L'administrateur de Moftal est prévenu."), { motif });
  };
  return (<>
    <Bouton onClick={() => setOuvert(v => !v)} aria-expanded={ouvert} aria-label={tr("Autres actions pour {nom}", { nom: e.nom })}>⋯</Bouton>
    {ouvert && (
      <div className="w-full flex flex-wrap gap-2">
        {confrere && <Bouton onClick={() => confirmer(tr("Retirer {nom} de vos confrères ? Vous ne pourrez plus vous écrire.", { nom: e.nom }), () => agir(e.lienId, "retirer"))}>{tr("Retirer")}</Bouton>}
        <Bouton onClick={() => confirmer(tr("Bloquer {nom} ? Il ne pourra plus vous trouver ni vous écrire.", { nom: e.nom }), () => agir(e.lienId, "bloquer"))}>{tr("Bloquer")}</Bouton>
        <Bouton onClick={signaler}>{tr("Signaler")}</Bouton>
      </div>
    )}
  </>);
}

function Recherche({ monType, appeler, apres, voirDemandes, dire }: {
  monType: string;
  appeler: <T,>(methode: string, chemin?: string, corps?: unknown) => Promise<T & Reponse>;
  apres: () => Promise<void>;
  voirDemandes: () => void;
  dire: (texte: string, erreur?: boolean) => void;
}) {
  const { tr } = useTraduction();
  const [type, setType] = useState(() => secteurDe(monType));
  const [nom, setNom] = useState("");
  const [ville, setVille] = useState("");
  const [page, setPage] = useState(1);
  const [liste, setListe] = useState<Trouve[] | null>(null);
  const [suite, setSuite] = useState(false);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState("");

  useEffect(() => {
    let fini = false;
    const t = setTimeout(async () => {
      const q = new URLSearchParams({ type, nom, ville, page: String(page) });
      const d = await appeler<{ etablissements: Trouve[]; suite: boolean }>("GET", `/annuaire?${q}`);
      if (fini) return;
      setErreur(d.success ? "" : d.message || "La recherche n'a pas abouti. Réessayez.");
      if (d.success) { setListe(l => (page > 1 && l ? [...l, ...d.etablissements] : d.etablissements)); setSuite(d.suite); }
    }, 350);
    return () => { fini = true; clearTimeout(t); };
  }, [appeler, type, nom, ville, page]);

  const demander = async (e: Trouve) => {
    setEnvoi(e.id);
    const d = await appeler<{ etat: Trouve["etat"]; lienId: string }>("POST", "/demandes", { vers: e.id });
    setEnvoi("");
    if (!d.success) { dire(tr(d.message || "La demande n'a pas été envoyée. Réessayez."), true); return; }
    setListe(l => l && l.map(x => (x.id === e.id ? { ...x, etat: d.etat, lienId: d.lienId } : x)));
    dire(d.etat === "confrere"
      ? tr("{nom} est maintenant votre confrère. Vous pouvez vous écrire.", { nom: e.nom })
      : tr("Demande envoyée à {nom}. Vous serez prévenu de sa réponse.", { nom: e.nom }));
    await apres();
  };

  const champ = "w-full min-h-[46px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-base";
  return (<>
    <div className="grid sm:grid-cols-3 gap-3 mb-4">
      <label className="text-sm font-semibold text-gray-700 dark:text-gray-200">{tr("Métier")}
        <select className={champ} value={type} onChange={e => { setType(e.target.value); setPage(1); }}>
          <option value={secteurDe(monType)}>{tr("Mon secteur")}</option>
          <option value="">{tr("Tous les métiers")}</option>
          {ADMIN_SERVICES.filter(s => s.type !== secteurDe(monType)).map(s => <option key={s.type} value={s.type}>{tr(metier(s.type))}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold text-gray-700 dark:text-gray-200">{tr("Ville")}
        <input className={champ} value={ville} onChange={e => { setVille(e.target.value); setPage(1); }} placeholder={tr("Ex : Conakry")} />
      </label>
      <label className="text-sm font-semibold text-gray-700 dark:text-gray-200">{tr("Nom de l'établissement")}
        <input className={champ} type="search" value={nom} onChange={e => { setNom(e.target.value); setPage(1); }} />
      </label>
    </div>
    {erreur && <p role="alert" className="mb-3 px-4 py-3 rounded-xl bg-red-50 text-red-800 text-sm">{tr(erreur)}</p>}
    {!liste && !erreur && <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>}
    {liste?.length === 0 && <p className="text-center text-gray-600 dark:text-gray-300 py-10">{tr("Aucun établissement trouvé. Essayez une autre ville ou « Tous les métiers ».")}</p>}
    <div className="space-y-2">
      {liste?.map(e => (
        <Carte key={e.id} e={e}>
          {e.etat === "confrere" ? <Bouton plein onClick={() => e.lienId && ecrireAuConfrere(e.lienId)}>{tr("Écrire")}</Bouton>
            : e.etat === "envoyee" ? <span className="text-sm text-gray-600 dark:text-gray-300">{tr("En attente de réponse")}</span>
            : e.etat === "recue" ? <Bouton plein onClick={voirDemandes}>{tr("Répondre à sa demande")}</Bouton>
            : <Bouton plein disabled={envoi === e.id} onClick={() => demander(e)}>{tr("Se connecter")}</Bouton>}
        </Carte>
      ))}
    </div>
    {suite && <div className="text-center mt-4"><Bouton onClick={() => setPage(p => p + 1)}>{tr("Voir plus")}</Bouton></div>}
  </>);
}

function Protection({ reseau, enCours, agir, changer }: {
  reseau: Reseau; enCours: boolean;
  agir: (lienId: string, action: string) => void;
  changer: (visible: boolean) => Promise<void>;
}) {
  const { tr } = useTraduction();
  const bloc = "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-4 mb-4";
  const liste = "list-disc pl-5 space-y-1 text-sm text-gray-700 dark:text-gray-200";
  return (<>
    <div className={bloc}>
      <h2 className="font-bold text-gray-900 dark:text-gray-100 mb-2">{tr("Ce que vos confrères voient")}</h2>
      <p className="text-sm text-gray-700 dark:text-gray-200">{tr("Seulement le nom, le logo, le métier et la ville de votre établissement.")} {tr("Vos produits et vos prix : uniquement si vous ouvrez votre catalogue, et uniquement à vos confrères.")}</p>
      <h2 className="font-bold text-gray-900 dark:text-gray-100 mt-4 mb-2">{tr("Ce que le réseau ne leur montre jamais")}</h2>
      <ul className={liste}>
        <li>{tr("Vos patients, clients, élèves et leurs dossiers")}</li>
        <li>{tr("Vos ventes, votre stock, votre argent et vos employés")}</li>
        <li>{tr("Votre téléphone, votre e-mail et votre nom personnel")}</li>
      </ul>
      <h2 className="font-bold text-gray-900 dark:text-gray-100 mt-4 mb-2">{tr("Vous gardez le contrôle")}</h2>
      <ul className={liste}>
        <li>{tr("Seuls les établissements approuvés par l'administrateur sont dans le réseau.")}</li>
        <li>{tr("Personne ne peut vous écrire ici comme confrère sans votre accord.")}</li>
        <li>{tr("Vous pouvez retirer, bloquer ou signaler un confrère à tout moment.")}</li>
        <li>{tr("N'écrivez pas le nom ni le dossier d'un patient ou d'un client dans une discussion sans son accord.")}</li>
      </ul>
    </div>
    <label className={`${bloc} flex items-center gap-3 cursor-pointer`}>
      <input type="checkbox" className="w-6 h-6 flex-shrink-0 accent-green-700" checked={reseau.visible} onChange={e => void changer(e.target.checked)} />
      <span>
        <span className="block font-bold text-gray-900 dark:text-gray-100">{tr("Apparaître dans la recherche des confrères")}</span>
        <span className="block text-sm text-gray-600 dark:text-gray-300">{tr("Décoché : plus aucune nouvelle demande. Vos confrères actuels restent, et vos clients vous voient toujours.")}</span>
      </span>
    </label>
    {reseau.bloques.length > 0 && (
      <Section titre={tr("Établissements bloqués")}>
        {reseau.bloques.map(e => <Carte key={e.lienId} e={e}><Bouton disabled={enCours} onClick={() => agir(e.lienId, "debloquer")}>{tr("Débloquer")}</Bouton></Carte>)}
      </Section>
    )}
  </>);
}
