import { trHors, localeDate } from "../i18n/traduction";
import PresenterPersonne from "./PresenterPersonne";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import PaymentModal from './PaymentModal';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002';

interface Props {
  scope: string; // 'quartier' | 'sous-prefecture'
  location: string;
  locationName: string;
}

interface Chef { numeroH: string; nom: string; photo: string | null }
interface Compte {
  id: string;
  /** Caisse totale : envoyée seulement aux 3 chefs (null pour les habitants) */
  soldes: { sante: number; orphelins: number; developpement: number; disponible: number; total: number } | null;
  totalDepose: number | null;
  totalDepense: number | null;
  chefs: Chef[];
  seuilConfirmation: number;
  estChef: boolean;
}
/** Un dépôt de la personne connectée (son reçu) */
interface MonDepot { id: string; montant: number; date: string; reference: string | null }
interface Demande {
  id: string;
  type: 'sante' | 'orphelins';
  montant: number;
  nombreSacs: number | null;
  beneficiaireNom: string | null;
  description: string | null;
  demandeurNom: string | null;
  confirmations: { numeroH: string; nom: string; date: string }[];
  statut: 'en_attente' | 'approuve' | 'rejete';
  date: string;
}

function getMyNumeroH(): string | null {
  try {
    const parsed = JSON.parse(localStorage.getItem('session_user') || '{}');
    return (parsed.userData || parsed)?.numeroH || null;
  } catch { return null; }
}

function fmt(n: number) { return n.toLocaleString('fr-FR'); }

export interface CompteSolidariteQuartierHandle {
  open: () => void;
}

const CompteSolidariteQuartier = forwardRef<CompteSolidariteQuartierHandle, Props>(function CompteSolidariteQuartier(
  { scope, location, locationName },
  ref
) {
  const { tr } = useTraduction()
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
  const [loading, setLoading] = useState(false);
  const [existe, setExiste] = useState<boolean | null>(null);
  const [peutCreer, setPeutCreer] = useState(false);
  const [compte, setCompte] = useState<Compte | null>(null);
  const [demandes, setDemandes] = useState<Demande[]>([]);
  const [mesDepots, setMesDepots] = useState<MonDepot[]>([]);
  const [erreur, setErreur] = useState('');
  const myNumeroH = getMyNumeroH();

  // Création du compte (admin)
  const [showCreer, setShowCreer] = useState(false);
  const [chef1, setChef1] = useState('');
  const [chef2, setChef2] = useState('');
  const [chef3, setChef3] = useState('');

  // Dépôt — réparti automatiquement 50% santé / 20% orphelins / 30% développement (bloqué)
  const [montantDepot, setMontantDepot] = useState('');
  const [showDepotPayment, setShowDepotPayment] = useState(false);
  const [showDetail, setShowDetail] = useState(false);

  // Demande de paiement (chef)
  const [showDemande, setShowDemande] = useState(false);
  const [demandeForm, setDemandeForm] = useState({ type: 'sante' as 'sante' | 'orphelins', montant: '', nombreSacs: '', beneficiaireNom: '', description: '' });
  const [demandeLoading, setDemandeLoading] = useState(false);

  const token = () => localStorage.getItem('token');

  const charger = useCallback(async () => {
    setLoading(true);
    setErreur('');
    try {
      const r = await fetch(
        `${API_BASE}/api/quartier-fund/mon-compte?scope=${encodeURIComponent(scope)}&location=${encodeURIComponent(location)}&locationName=${encodeURIComponent(locationName)}`,
        { headers: { Authorization: `Bearer ${token()}` } }
      );
      const d = await r.json();
      if (d.success) {
        setExiste(d.existe);
        setPeutCreer(!!d.peutCreer);
        if (d.existe) {
          setCompte(d.compte);
          setDemandes(d.demandes || []);
          setMesDepots(d.mesDepots || []);
        }
      } else {
        setErreur(trHors(d.message || 'Erreur.'));
      }
    } catch {
      setErreur(tr("Impossible de contacter le serveur."));
    } finally {
      setLoading(false);
    }
  }, [scope, location, locationName, tr]);

  useEffect(() => { if (open) charger(); }, [open, charger]);

  const estAdminPrincipal = myNumeroH === 'G7C7P7R7E7F7 7';

  async function creerCompte() {
    if (!chef1) return alert(tr("Le chef 1 est requis."));
    if (!chef2 && !estAdminPrincipal) return alert(tr("Il faut désigner au moins 2 chefs."));
    setLoading(true);
    try {
      const r = await fetch(`${API_BASE}/api/quartier-fund/creer`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, location, locationName, chef1NumeroH: chef1, chef2NumeroH: chef2, chef3NumeroH: chef3 || undefined })
      });
      const d = await r.json();
      if (d.success) {
        setShowCreer(false);
        await charger();
      } else {
        alert(trHors(d.message || 'Erreur.'));
      }
    } catch {
      alert(tr("Impossible de contacter le serveur."));
    } finally {
      setLoading(false);
    }
  }

  function deposer() {
    const m = parseInt(montantDepot, 10);
    if (!m || m < 1000) return alert(tr("Montant minimum : 1 000 GNF"));
    setShowDepotPayment(true);
  }

  async function onDepotSuccess() {
    setShowDepotPayment(false);
    setMontantDepot('');
    await charger();
  }

  async function envoyerDemande() {
    if (demandeForm.type === 'sante') {
      const m = parseInt(demandeForm.montant, 10);
      if (!m || m <= 0) return alert(tr("Montant invalide."));
      if (!demandeForm.beneficiaireNom.trim()) return alert(tr("Indiquez le nom de l'hôpital."));
    } else {
      const sacs = parseInt(demandeForm.nombreSacs, 10);
      if (!sacs || sacs < 1) return alert(tr("Indiquez un nombre de sacs de riz valide."));
    }
    setDemandeLoading(true);
    try {
      const r = await fetch(`${API_BASE}/api/quartier-fund/demander`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, location, ...demandeForm })
      });
      const d = await r.json();
      if (d.success) {
        setShowDemande(false);
        setDemandeForm({ type: 'sante', montant: '', nombreSacs: '', beneficiaireNom: '', description: '' });
        await charger();
      } else {
        alert(trHors(d.message || 'Erreur.'));
      }
    } catch {
      alert(tr("Impossible de contacter le serveur."));
    } finally {
      setDemandeLoading(false);
    }
  }

  async function confirmer(id: string) {
    setLoading(true);
    try {
      const r = await fetch(`${API_BASE}/api/quartier-fund/confirmer/${id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}` }
      });
      const d = await r.json();
      if (!d.success) alert(trHors(d.message || 'Erreur.'));
      await charger();
    } catch {
      alert(tr("Impossible de contacter le serveur."));
    } finally {
      setLoading(false);
    }
  }

  async function rejeter(id: string) {
    if (!confirm(tr("Rejeter cette demande ?"))) return;
    setLoading(true);
    try {
      const r = await fetch(`${API_BASE}/api/quartier-fund/rejeter/${id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}` }
      });
      const d = await r.json();
      if (!d.success) alert(trHors(d.message || 'Erreur.'));
      await charger();
    } catch {
      alert(tr("Impossible de contacter le serveur."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setOpen(false)}>
          <div
            className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[88vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center justify-between">
              <h2 className="font-black text-base">{tr("💰 Caisse —")}{" "}{locationName}</h2>
              <button onClick={() => setOpen(false)} className="text-gray-400 text-xl leading-none">✕</button>
            </div>

            <div className="p-4 space-y-4">
              {erreur && <div className="bg-red-50 text-red-700 text-sm p-2 rounded-lg">{trHors(erreur)}</div>}
              {loading && !compte && existe === null && <div className="text-center text-sm text-gray-400 py-6">{tr("Chargement...")}</div>}

              {existe === false && (
                <div className="text-center py-6 space-y-3">
                  <p className="text-sm text-gray-500">
                    {tr("Pas encore de Compte Solidarité pour")}{" "}{locationName}.
                  </p>
                  {peutCreer ? (
                    !showCreer ? (
                      <button
                        onClick={() => { if (estAdminPrincipal && myNumeroH) setChef1(myNumeroH); setShowCreer(true); }}
                        className="px-4 py-2 rounded-full bg-cyan-700 text-white text-sm font-bold"
                      >
                        {tr("Créer le compte")}
                      </button>
                    ) : (
                      <div className="text-left space-y-2 bg-gray-50 p-3 rounded-xl">
                        <p className="text-xs text-gray-500 mb-1">
                          {estAdminPrincipal
                            ? tr("En tant qu'admin, tu peux créer seule (pour voir le compte) ou désigner directement les chefs.")
                            : tr("Désigne 2 ou 3 chefs (numéro H). 2 confirmations seront requises pour chaque paiement.")}
                        </p>
                        <input value={chef1} onChange={e => setChef1(e.target.value)} placeholder={tr("Numéro H — Chef 1")} className="w-full border rounded-lg px-3 py-2 text-sm" />
                        <input value={chef2} onChange={e => setChef2(e.target.value)} placeholder={trHors("Numéro H — Chef 2{a}", { a: estAdminPrincipal ? ' (optionnel)' : '' })} className="w-full border rounded-lg px-3 py-2 text-sm" />
                        <input value={chef3} onChange={e => setChef3(e.target.value)} placeholder={tr("Numéro H — Chef 3 (optionnel)")} className="w-full border rounded-lg px-3 py-2 text-sm" />
                        <button onClick={creerCompte} disabled={loading} className="w-full py-2 rounded-full bg-cyan-700 text-white text-sm font-bold disabled:opacity-50">
                          {tr("Confirmer la création")}
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="text-xs text-gray-400">{tr("Seul un administrateur peut créer ce compte.")}</p>
                  )}
                </div>
              )}

              {existe && compte && (
                <>
                  {/* Caisse totale : seulement les 3 chefs. Les habitants déposent sans la voir. */}
                  {!compte.soldes && (
                    <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-center">
                      <div className="text-3xl mb-1">🔒</div>
                      <p className="text-sm font-bold text-amber-900">{tr("Seuls les responsables du quartier voient la caisse.")}</p>
                      <p className="text-xs text-amber-700 mt-1">{tr("💵 Vous pouvez déposer de l'argent. Vos reçus restent ici.")}</p>
                    </div>
                  )}
                  {compte.soldes && (<>
                  <div className="bg-cyan-50 rounded-xl p-4 text-center">
                    <div className="text-xs text-cyan-700 font-bold">{tr("💰 Solde total")}</div>
                    <div className="text-2xl font-black text-cyan-900">{fmt(compte.soldes.total)} GNF</div>
                    <button onClick={() => setShowDetail(v => !v)} className="text-[11px] text-cyan-700 underline mt-1">
                      {showDetail ? tr("Cacher le détail") : tr("Voir le détail")}
                    </button>
                  </div>

                  {showDetail && (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-emerald-50 rounded-xl p-2 text-center">
                        <div className="text-[10px] text-emerald-700 font-bold">{tr("🏥 Santé")}</div>
                        <div className="text-sm font-black text-emerald-800">{fmt(compte.soldes.sante)}</div>
                      </div>
                      <div className="bg-amber-50 rounded-xl p-2 text-center">
                        <div className="text-[10px] text-amber-700 font-bold">{tr("🍚 Orphelins")}</div>
                        <div className="text-sm font-black text-amber-800">{fmt(compte.soldes.orphelins)}</div>
                      </div>
                      <div className="bg-gray-100 rounded-xl p-2 text-center">
                        <div className="text-[10px] text-gray-500 font-bold">{tr("🔒 Projets")}</div>
                        <div className="text-sm font-black text-gray-600">{fmt(compte.soldes.developpement)}</div>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-gray-400 text-center">
                    {tr("Chaque dépôt est réparti automatiquement : 50% santé, 20% orphelins, 30% projets (bloqué pour le moment). Jamais de retrait en argent. Total déposé depuis le début :")}{" "}{fmt(compte.totalDepose ?? 0)}{" "}{tr("GNF.")}
                  </p>
                  </>)}

                  {/* Chefs */}
                  <div className="bg-gray-50 rounded-xl p-3">
                    <p className="text-xs font-bold text-gray-600 mb-1.5">{tr("Chefs gestionnaires (")}{compte.seuilConfirmation}{" "}{tr("confirmations requises)")}</p>
                    <div className="flex flex-wrap gap-2">
                      {compte.chefs.map(c => (
                        <span key={c.numeroH} className="text-xs bg-white border px-2 py-1 rounded-full">
                          {c.nom || c.numeroH}{c.numeroH === myNumeroH ? tr(" (toi)") : ''}
                        </span>
                      ))}
                    </div>
                  </div>

                  {compte.estChef && <PresenterPersonne />}

                  {/* Dépôt */}
                  <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-gray-600">{tr("Déposer de l'argent")}</p>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={montantDepot}
                        onChange={e => setMontantDepot(e.target.value)}
                        placeholder={tr("Montant (GNF)")}
                        className="flex-1 border rounded-lg px-3 py-2 text-sm"
                      />
                      <button onClick={deposer} className="px-4 py-2 rounded-lg bg-cyan-700 text-white text-sm font-bold">{tr("Déposer")}</button>
                    </div>
                  </div>

                  {/* Mes dépôts (reçus) — chaque habitant voit les siens */}
                  {mesDepots.length > 0 && (
                    <div className="bg-gray-50 rounded-xl p-3 space-y-1.5">
                      <p className="text-xs font-bold text-gray-600">{tr("🧾 Mes dépôts")}</p>
                      {mesDepots.map(m => (
                        <div key={m.id} className="flex items-center justify-between text-sm bg-white rounded-lg px-3 py-2 border">
                          <span className="text-gray-500 text-xs">{new Date(m.date).toLocaleDateString(localeDate(), { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                          <span className="font-bold text-green-700">+{fmt(m.montant)} GNF</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Demande de paiement (chef seulement) */}
                  {compte.estChef && (
                    <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-gray-600">{tr("Demander un paiement")}</p>
                        {!showDemande && (
                          <button onClick={() => setShowDemande(true)} className="text-xs font-bold text-cyan-700">{tr("+ Nouvelle demande")}</button>
                        )}
                      </div>
                      {showDemande && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => setDemandeForm(f => ({ ...f, type: 'sante' }))}
                              className={`flex-1 py-1.5 rounded-full text-xs font-bold ${demandeForm.type === 'sante' ? 'bg-emerald-600 text-white' : 'bg-white border text-gray-600'}`}
                            >{tr("🏥 Santé (hôpital)")}</button>
                            <button
                              onClick={() => setDemandeForm(f => ({ ...f, type: 'orphelins' }))}
                              className={`flex-1 py-1.5 rounded-full text-xs font-bold ${demandeForm.type === 'orphelins' ? 'bg-amber-600 text-white' : 'bg-white border text-gray-600'}`}
                            >{tr("🍚 Orphelins (riz)")}</button>
                          </div>
                          <input
                            value={demandeForm.beneficiaireNom}
                            onChange={e => setDemandeForm(f => ({ ...f, beneficiaireNom: e.target.value }))}
                            placeholder={demandeForm.type === 'sante' ? tr("Nom de l'hôpital") : tr("Nom de l'orphelin/tuteur")}
                            className="w-full border rounded-lg px-3 py-2 text-sm"
                          />
                          {demandeForm.type === 'sante' ? (
                            <input
                              type="number"
                              value={demandeForm.montant}
                              onChange={e => setDemandeForm(f => ({ ...f, montant: e.target.value }))}
                              placeholder={tr("Montant (GNF)")}
                              className="w-full border rounded-lg px-3 py-2 text-sm"
                            />
                          ) : (
                            <input
                              type="number"
                              value={demandeForm.nombreSacs}
                              onChange={e => setDemandeForm(f => ({ ...f, nombreSacs: e.target.value }))}
                              placeholder={tr("Nombre de sacs de riz")}
                              className="w-full border rounded-lg px-3 py-2 text-sm"
                            />
                          )}
                          <textarea
                            value={demandeForm.description}
                            onChange={e => setDemandeForm(f => ({ ...f, description: e.target.value }))}
                            placeholder={tr("Détails (raison, contact...)")}
                            className="w-full border rounded-lg px-3 py-2 text-sm"
                            rows={2}
                          />
                          <div className="flex flex-wrap gap-2">
                            <button onClick={() => setShowDemande(false)} className="flex-1 py-2 rounded-full border text-sm font-bold text-gray-600">{tr("Annuler")}</button>
                            <button onClick={envoyerDemande} disabled={demandeLoading} className="flex-1 py-2 rounded-full bg-cyan-700 text-white text-sm font-bold disabled:opacity-50">{tr("Envoyer")}</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Liste des demandes */}
                  {demandes.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-gray-600">{tr("Demandes de paiement")}</p>
                      {demandes.map(d => (
                        <div key={d.id} className="border rounded-xl p-3 text-sm space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold">{d.type === 'sante' ? '🏥' : '🍚'} {fmt(d.montant)} GNF</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              d.statut === 'approuve' ? 'bg-green-100 text-green-700' :
                              d.statut === 'rejete' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                            }`}>{d.statut === 'approuve' ? tr("Payé") : d.statut === 'rejete' ? tr("Rejeté") : tr("En attente")}</span>
                          </div>
                          {d.type === 'orphelins' && d.nombreSacs && <p className="text-xs text-gray-500">{d.nombreSacs}{" "}{tr("sac(s) de riz")}</p>}
                          {d.beneficiaireNom && <p className="text-xs text-gray-500">{tr("Vers :")}{" "}{d.beneficiaireNom}</p>}
                          {d.description && <p className="text-xs text-gray-400">{d.description}</p>}
                          <p className="text-[11px] text-gray-400">
                            {tr("Demandé par")}{" "}{d.demandeurNom} · {d.confirmations.length}/{compte.seuilConfirmation}{" "}{tr("confirmation(s)")}
                          </p>
                          {d.statut === 'en_attente' && compte.estChef && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {!d.confirmations.some(c => c.numeroH === myNumeroH) && (
                                <button onClick={() => confirmer(d.id)} className="flex-1 py-1.5 rounded-full bg-green-600 text-white text-xs font-bold">
                                  {tr("Confirmer")}
                                </button>
                              )}
                              <button onClick={() => rejeter(d.id)} className="flex-1 py-1.5 rounded-full bg-red-50 text-red-600 text-xs font-bold border border-red-200">
                                {tr("Rejeter")}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <PaymentModal
        isOpen={showDepotPayment}
        onClose={() => setShowDepotPayment(false)}
        onSuccess={onDepotSuccess}
        amount={parseInt(montantDepot) || 0}
        purpose="wallet_depot_quartier_fund"
        relatedId={`${scope}:${location}:${montantDepot}`}
        description={`Dépôt Compte Solidarité — ${locationName}`}
      />
    </>
  );
});

export default CompteSolidariteQuartier;
