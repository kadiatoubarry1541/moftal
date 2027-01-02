import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import ReglageLivraison from "../components/ReglageLivraison";
import BoutonRetour from "../components/BoutonRetour";
import CarteCommande from "../components/CarteCommande";
import { appelCommandes, type CommandePayee, type StatutCommande } from "../utils/commandesMoftal";

const FILTRES: { cle: string; texte: string; statuts: StatutCommande[] }[] = [
  { cle: "encours", texte: "À traiter", statuts: ["paye", "prete"] },
  { cle: "route", texte: "En route", statuts: ["recuperee"] },
  { cle: "confirmer", texte: "À confirmer par le client", statuts: ["livree"] },
  { cle: "rendre", texte: "À rembourser", statuts: ["a_rembourser"] },
  { cle: "fini", texte: "Terminées", statuts: ["validee", "rembourse"] },
  { cle: "services", texte: "Services payés", statuts: [] },
];

/** Tout l'argent payé aux pros : Moftal va chercher, livre, et le pro est payé quand le client confirme par vidéo. */
export default function AdminCommandes() {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<CommandePayee[] | null>(null);
  const [filtre, setFiltre] = useState("encours");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(() => appelCommandes("admin/commandes").then(d => setListe(d.commandes)).catch((e: Error) => setErreur(e.message)), []);
  useEffect(() => { charger(); }, [charger]);

  const agir = async (c: CommandePayee, action: string, question: string, corps: object = {}) => {
    if (envoi || (question && !window.confirm(tr(question)))) return;
    setEnvoi(true); setErreur("");
    try { await appelCommandes(`admin/commandes/${c.id}/${action}`, corps); await charger(); }
    catch (e) { setErreur((e as Error).message); }
    finally { setEnvoi(false); }
  };
  const annuler = (c: CommandePayee) => {
    const raison = window.prompt(tr("Raison de l'annulation (le client la verra) :"));
    if (raison?.trim()) agir(c, "annuler", "", { raison });
  };
  const debloquer = (c: CommandePayee) => {
    const raison = window.prompt(tr("Payer le professionnel sans la vidéo du client. Pourquoi ?"));
    if (raison?.trim()) agir(c, "debloquer", "", { raison });
  };
  const dans = (cle: string) => (liste || []).filter(c => cle === "services" ? c.genre === "service" : c.genre !== "service" && FILTRES.find(f => f.cle === cle)!.statuts.includes(c.statut));
  const b = "flex-1 min-w-[130px] px-3 py-3 rounded-xl text-sm font-bold disabled:opacity-50";

  return (
    <div className="max-w-3xl mx-auto px-4 py-5">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 text-gray-900 dark:text-white">📦 {tr("Commandes")}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{tr("L'argent du client est gardé par Moftal. Le professionnel est payé quand le client confirme par une courte vidéo, ou après 3 jours sans problème signalé.")}</p>
      <ReglageLivraison />
      <div className="flex gap-2 flex-wrap mb-4">
        {FILTRES.map(f => (
          <button key={f.cle} onClick={() => setFiltre(f.cle)} className={`px-4 py-2 rounded-full text-sm font-bold ${filtre === f.cle ? "bg-green-700 text-white" : "bg-white text-gray-700 border border-gray-300"}`}>{tr(f.texte)} ({dans(f.cle).length})</button>
        ))}
      </div>
      {erreur && <p role="alert" className="text-sm font-semibold text-red-600 mb-3">{tr(erreur)}</p>}
      {!liste && !erreur && <p className="text-sm text-gray-500">{tr("Chargement…")}</p>}
      {liste && dans(filtre).length === 0 && <p className="text-sm text-gray-500">{tr("Aucune commande ici.")}</p>}
      <div className="grid gap-3">
        {dans(filtre).map(c => (
          <CarteCommande key={c.id} c={c}>
            {c.genre === "service" ? <div><b>{c.nom}</b> → <b>{c.etablissement}</b></div> : (<>
            {c.video && <video src={c.video} controls playsInline preload="metadata" style={{ width: "100%", maxHeight: 260, background: "black", borderRadius: 12, marginTop: 6 }} />}
            {c.debloque_par && <div>{c.debloque_par === "auto" ? <>⏱️ {tr("Payé automatiquement : aucun problème signalé en 3 jours.")}</> : <>🔓 {tr("Payé sans vidéo, par décision de l'administration.")}</>}</div>}
            <div style={{ marginTop: 6 }}><b>{tr("Chercher chez")}</b> : {c.etablissement} {[c.pro_adresse, c.pro_ville].filter(Boolean).join(", ")} {c.pro_telephone && <a className="text-blue-700" href={`tel:${c.pro_telephone}`}>📞 {c.pro_telephone}</a>}</div>
            <div><b>{c.mode_service === "livraison" ? tr("Livrer à") : tr("Le client vient chercher")}</b> : {c.nom} {c.adresse && `— ${c.adresse}`} {c.telephone && <a className="text-blue-700" href={`tel:${c.telephone}`}>📞 {c.telephone}</a>}</div>
            <div className="flex gap-2 flex-wrap mt-2">
              {(c.statut === "paye" || c.statut === "prete") && c.mode_service === "livraison" && <button disabled={envoi} onClick={() => agir(c, "recuperee", "")} className={`${b} bg-blue-700 text-white`}>{tr("Récupérée chez le pro")}</button>}
              {["paye", "prete", "recuperee"].includes(c.statut) && <button disabled={envoi} onClick={() => agir(c, "livree", "Le client a bien reçu la commande ? Il devra confirmer par vidéo.")} className={`${b} bg-green-700 text-white`}>{tr("Livrée au client")}</button>}
              {c.statut === "livree" && <button disabled={envoi} onClick={() => debloquer(c)} className={`${b} bg-amber-600 text-white`}>{tr("Payer sans la vidéo")}</button>}
              {["paye", "prete", "recuperee", "livree"].includes(c.statut) && <button disabled={envoi} onClick={() => annuler(c)} className={`${b} bg-red-50 text-red-700 border border-red-200`}>{tr("Annuler")}</button>}
              {c.statut === "a_rembourser" && <button disabled={envoi} onClick={() => agir(c, "remboursee", "Avez-vous déjà renvoyé l'argent au client ?")} className={`${b} bg-red-700 text-white`}>{tr("J'ai remboursé le client")}</button>}
            </div>
            </>)}
          </CarteCommande>
        ))}
      </div>
    </div>
  );
}
