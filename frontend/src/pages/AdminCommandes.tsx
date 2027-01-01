import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import CarteCommande from "../components/CarteCommande";
import { appelCommandes, type CommandePayee, type StatutCommande } from "../utils/commandesMoftal";

const FILTRES: { cle: string; texte: string; statuts: StatutCommande[] }[] = [
  { cle: "encours", texte: "À traiter", statuts: ["paye", "prete"] },
  { cle: "route", texte: "En route", statuts: ["recuperee"] },
  { cle: "rendre", texte: "À rembourser", statuts: ["a_rembourser"] },
  { cle: "fini", texte: "Terminées", statuts: ["livree", "rembourse"] },
];

/** Toutes les commandes payées : Moftal va chercher chez le pro, livre, et le pro est payé à la livraison. */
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
  const dans = (cle: string) => (liste || []).filter(c => FILTRES.find(f => f.cle === cle)!.statuts.includes(c.statut));
  const b = "flex-1 min-w-[130px] px-3 py-3 rounded-xl text-sm font-bold disabled:opacity-50";

  return (
    <div className="max-w-3xl mx-auto px-4 py-5">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 text-gray-900 dark:text-white">📦 {tr("Commandes")}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{tr("L'argent du client est gardé par Moftal. Le professionnel est payé quand vous confirmez la livraison.")}</p>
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
            <div style={{ marginTop: 6 }}><b>{tr("Chercher chez")}</b> : {c.etablissement} {[c.pro_adresse, c.pro_ville].filter(Boolean).join(", ")} {c.pro_telephone && <a className="text-blue-700" href={`tel:${c.pro_telephone}`}>📞 {c.pro_telephone}</a>}</div>
            <div><b>{c.mode_service === "livraison" ? tr("Livrer à") : tr("Le client vient chercher")}</b> : {c.nom} {c.adresse && `— ${c.adresse}`} {c.telephone && <a className="text-blue-700" href={`tel:${c.telephone}`}>📞 {c.telephone}</a>}</div>
            <div className="flex gap-2 flex-wrap mt-2">
              {(c.statut === "paye" || c.statut === "prete") && c.mode_service === "livraison" && <button disabled={envoi} onClick={() => agir(c, "recuperee", "")} className={`${b} bg-blue-700 text-white`}>{tr("Récupérée chez le pro")}</button>}
              {["paye", "prete", "recuperee"].includes(c.statut) && <button disabled={envoi} onClick={() => agir(c, "livree", "Le client a bien reçu la commande ? Le professionnel sera payé.")} className={`${b} bg-green-700 text-white`}>{tr("Livrée au client")}</button>}
              {["paye", "prete", "recuperee"].includes(c.statut) && <button disabled={envoi} onClick={() => annuler(c)} className={`${b} bg-red-50 text-red-700 border border-red-200`}>{tr("Annuler")}</button>}
              {c.statut === "a_rembourser" && <button disabled={envoi} onClick={() => agir(c, "remboursee", "Avez-vous déjà renvoyé l'argent au client ?")} className={`${b} bg-red-700 text-white`}>{tr("J'ai remboursé le client")}</button>}
            </div>
          </CarteCommande>
        ))}
      </div>
    </div>
  );
}
