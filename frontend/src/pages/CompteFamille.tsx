import { trHors, localeDate } from "../i18n/traduction";
import PresenterPersonne from "../components/PresenterPersonne";
import { useState, useEffect } from 'react';
import { useTraduction } from "../i18n/traduction";
import { useNavigate } from 'react-router-dom';
import { getDeviseUtilisateur, formaterMontant, type DeviseInfo } from '../utils/currency';
import { ReçuTransaction, type DonneesReçu } from '../components/ReçuTransaction';
import PaymentModal from '../components/PaymentModal';
import LogoEtablissement from "../components/LogoEtablissement";
import type { CompteFamille, InfosRiz, SoldesFamille, TransactionFamille } from '../types/compteFamille';
import type { CompteProfessionnel } from '../types/pro';
import LogoArbreFamille from "../components/LogoArbreFamille";

const API = import.meta.env.VITE_API_URL || 'http://localhost:5002';

const CATEGORIES: { key: keyof SoldesFamille; label: string; pct: number; color: string; icon: string }[] = [
  { key: 'reserve',    label: 'Réserve bloquée',  pct: 20, color: '#1e3a5f', icon: '🔒' },
  { key: 'sante',      label: 'Santé',             pct: 40, color: '#1a8f1a', icon: '🏥' },
  { key: 'nourriture', label: 'Nourriture',        pct: 20, color: '#d97706', icon: '🌾' },
  { key: 'urgence',    label: 'Urgence',           pct: 5,  color: '#dc2626', icon: '🚨' },
  { key: 'projet',     label: 'Projet collectif',  pct: 15, color: '#7c3aed', icon: '🤝' },
];

const TYPE_MAP: Record<string, string> = {
  depot:               'Dépôt',
  paiement_sante:      'Paiement santé',
  paiement_nourriture: 'Paiement nourriture',
  urgence:             'Urgence',
  projet:              'Projet collectif',
  reserve_deblocage:   'Déblocage réserve',
};

export default function CompteFamille() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const devise: DeviseInfo = getDeviseUtilisateur();

  const [compte, setCompte] = useState<CompteFamille | null>(null);
  const [transactions, setTransactions] = useState<TransactionFamille[]>([]);
  const [loading, setLoading] = useState(true);
  const [existe, setExiste] = useState(false);
  const [nbMembres, setNbMembres] = useState(0);
  const [msgErreur, setMsgErreur] = useState('');

  // Âge de l'utilisateur (restriction budget < 40 ans)

  // Dépôt
  const [montantDepot, setMontantDepot] = useState('');
  const [showDepotPayment, setShowDepotPayment] = useState(false);

  const [showRepartition, setShowRepartition] = useState(false);

  // Paiement direct vers une clinique/hôpital vérifié (Moftal Pay interne, santé uniquement)
  // Ouvert directement depuis la Caisse (« Payer une clinique ou médecin »)
  const [showPayerPro, setShowPayerPro] = useState(() => new URLSearchParams(window.location.search).get('payer') === 'clinique');
  const [rechercheProQ, setRechercheProQ] = useState('');
  const [proResults, setProResults] = useState<CompteProfessionnel[]>([]);
  const [proSelectionne, setProSelectionne] = useState<CompteProfessionnel | null>(null);
  const [montantPayerPro, setMontantPayerPro] = useState('');
  const [descriptionPayerPro, setDescriptionPayerPro] = useState('');
  const [loadingPayerPro, setLoadingPayerPro] = useState(false);

  // Achat de riz auprès de l'admin (budget nourriture)
  const [rizInfo, setRizInfo] = useState<InfosRiz | null>(null);
  const [showAcheterRiz, setShowAcheterRiz] = useState(false);
  const [nombreSacs, setNombreSacs] = useState('');
  const [loadingRiz, setLoadingRiz] = useState(false);

  // Reçu à afficher après opération
  const [reçu, setReçu] = useState<DonneesReçu | null>(null);

  const token = localStorage.getItem('token');



  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { charger(); }, []);

  useEffect(() => {
    fetch(`${API}/api/family-fund/riz-info`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setRizInfo(d); })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  async function charger() {
    try {
      setLoading(true);
      const r = await fetch(`${API}/api/family-fund/mon-compte`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const d = await r.json();
      if (!d.success) {
        setMsgErreur(trHors(d.message || 'Erreur lors du chargement.'));
        return d;
      }
      setNbMembres(d.nbMembres || 0);
      if (d.existe) {
        setExiste(true);
        setCompte(d.compte);
        setTransactions(d.transactions || []);
      } else {
        setExiste(false);
        if (!d.nbMembres && d.message?.includes('nom de famille')) {
          setMsgErreur(d.message);
        }
      }
      return d;
    } catch {
      setMsgErreur(trHors('Impossible de contacter le serveur.'));
    } finally {
      setLoading(false);
    }
  }

  function deposer() {
    const montant = parseInt(montantDepot);
    if (!montant || montant < 1000) return alert(tr("Montant minimum : 1 000 GNF"));
    setShowDepotPayment(true);
  }

  async function onDepotSuccess() {
    setShowDepotPayment(false);
    setMontantDepot('');
    const d = await charger();
    const derniere = d?.transactions?.[0];
    const session = JSON.parse(localStorage.getItem('session_user') || '{}');
    const u = session.userData || session;
    setReçu({
      id: derniere?.id || Date.now().toString(),
      type: 'depot',
      montant: derniere?.montant ?? parseInt(montantDepot),
      date: derniere?.created_at || new Date().toISOString(),
      acteurNom: `${u?.prenom || ''} ${u?.nomFamille || ''}`.trim(),
      nomFamille: compte?.nomFamille,
      repartition: derniere?.repartition,
    });
  }

  async function acheterRiz() {
    const sacs = parseInt(nombreSacs);
    if (!sacs || sacs < 1) return alert(tr("Indiquez un nombre de sacs valide"));
    setLoadingRiz(true);
    try {
      const r = await fetch(`${API}/api/family-fund/acheter-riz`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombreSacs: sacs })
      });
      const d = await r.json();
      if (d.success) {
        setShowAcheterRiz(false);
        setNombreSacs('');
        const session = JSON.parse(localStorage.getItem('session_user') || '{}');
        const u = session.userData || session;
        setReçu({
          id: Date.now().toString(),
          type: 'paiement_nourriture',
          montant: d.montant,
          date: new Date().toISOString(),
          acteurNom: `${u?.prenom || ''} ${u?.nomFamille || ''}`.trim(),
          beneficiaireNom: 'Riz Moftal (Admin)',
          description: `${sacs} sac(s) de riz`,
          nomFamille: compte?.nomFamille,
        });
        charger();
      } else {
        alert(trHors(d.message));
      }
    } finally { setLoadingRiz(false); }
  }

  async function rechercherPros(q: string) {
    setRechercheProQ(q);
    setProSelectionne(null);
    if (q.trim().length < 2) { setProResults([]); return; }
    try {
      const r = await fetch(`${API}/api/professionals/search?q=${encodeURIComponent(q.trim())}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const d = await r.json();
      const filtres = (d.accounts || []).filter((a: CompteProfessionnel) =>
        a.type === 'clinic' && a.status === 'approved'
      );
      setProResults(filtres);
    } catch { setProResults([]); }
  }

  async function payerPro() {
    const montant = parseInt(montantPayerPro);
    if (!montant || montant < 100) return alert(tr("Montant minimum : 100 GNF"));
    if (!proSelectionne) return alert(tr("Sélectionnez un professionnel dans les résultats"));
    setLoadingPayerPro(true);
    try {
      const r = await fetch(`${API}/api/moftal-pay/paiement-interne`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          montant,
          proAccountId: proSelectionne.id,
          categorie: 'sante',
          description: descriptionPayerPro || `Paiement famille → ${proSelectionne.name}`
        })
      });
      const d = await r.json();
      if (d.success) {
        setShowPayerPro(false);
        setProSelectionne(null); setRechercheProQ(''); setProResults([]);
        setMontantPayerPro(''); setDescriptionPayerPro('');
        const session = JSON.parse(localStorage.getItem('session_user') || '{}');
        const u = session.userData || session;
        setReçu({
          id: Date.now().toString(),
          type: 'paiement_sante',
          montant,
          date: new Date().toISOString(),
          acteurNom: `${u?.prenom || ''} ${u?.nomFamille || ''}`.trim(),
          beneficiaireNom: proSelectionne.name,
          description: descriptionPayerPro,
          nomFamille: compte?.nomFamille,
          proNom: proSelectionne.name,
          logoUrl: proSelectionne.photo || null,
        });
        charger();
      } else {
        alert(trHors(d.message));
      }
    } finally { setLoadingPayerPro(false); }
  }

  // Le solde n'est envoyé par le serveur qu'aux 3 chefs de la famille
  // (Patriarche, Porte-parole, Délégué) : les autres déposent sans le voir.
  const peutVoirBudget = !!compte?.estAdmin && !!compte?.soldes;

  if (loading) return (
    <div className="min-h-screen flex flex-col" style={{ background: '#0d2040' }}>
      <div style={{ background:"linear-gradient(135deg,#0d2040,#1e3a5f)", padding:"0 16px", height:56, display:"flex", alignItems:"center", justifyContent:"space-between", position:"sticky", top:0, zIndex:100 }}>
        <button onClick={() => navigate(-1)} style={{ whiteSpace: "nowrap", flexShrink: 0, background:"none", border:"none", color:"rgba(255,255,255,0.8)", fontSize:14, cursor:"pointer", display:"flex", alignItems:"center", gap:6, padding:"8px 12px", borderRadius:8 }}>
          {tr("← Retour")}
        </button>
        <img src="/logo-moftal-pay.svg" alt={tr("Moftal Pay")} style={{ height:40, width:"auto" }} />
        <div style={{ width:80 }} />
      </div>
      <div className="flex-1 flex items-center justify-center" style={{ background: '#f0f4ff' }}>
        <div className="text-center">
          <div className="text-4xl mb-3">💰</div>
          <p className="text-gray-500">{tr("Chargement du compte famille...")}</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen pb-10" style={{ background: '#f0f4ff' }}>

      {/* Header Moftal Pay */}
      <div style={{ background:"linear-gradient(135deg,#0d2040,#1e3a5f)", padding:"0 16px", height:56, display:"flex", alignItems:"center", justifyContent:"space-between", position:"sticky", top:0, zIndex:100, boxShadow:"0 2px 12px rgba(0,0,0,0.3)" }}>
        <button onClick={() => navigate(-1)} style={{ whiteSpace: "nowrap", flexShrink: 0, background:"none", border:"none", color:"rgba(255,255,255,0.8)", fontSize:14, cursor:"pointer", display:"flex", alignItems:"center", gap:6, padding:"8px 12px", borderRadius:8, transition:"all 0.15s" }}
          onMouseEnter={e => (e.currentTarget.style.background="rgba(255,255,255,0.1)")}
          onMouseLeave={e => (e.currentTarget.style.background="none")}>
          {tr("← Retour")}
        </button>
        <img src="/logo-moftal-pay.svg" alt={tr("Moftal Pay")} style={{ height:40, width:"auto" }} />
        <div style={{ width:80 }} />
      </div>

      {/* Reçu modal */}
      {reçu && (
        <ReçuTransaction
          id={reçu.id}
          type={reçu.type}
          montant={reçu.montant}
          date={reçu.date}
          acteurNom={reçu.acteurNom}
          beneficiaireNom={reçu.beneficiaireNom}
          beneficiaireContact={reçu.beneficiaireContact}
          description={reçu.description}
          nomFamille={reçu.nomFamille}
          repartition={reçu.repartition}
          proNom={reçu.proNom}
          logoUrl={reçu.logoUrl}
          onClose={() => setReçu(null)}
        />
      )}

      <PaymentModal
        isOpen={showDepotPayment}
        onClose={() => setShowDepotPayment(false)}
        onSuccess={onDepotSuccess}
        amount={parseInt(montantDepot) || 0}
        purpose="wallet_depot_famille"
        relatedId={montantDepot}
        description="Dépôt compte famille Moftal Pay"
      />

      {/* Header */}
      <div className="w-full py-8 px-4 text-center" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
        <div className="text-4xl mb-2">💰</div>
        <h1 className="text-white font-black text-2xl">{tr("Moftal Pay — Compte Famille")}</h1>
        <p className="text-blue-200 text-xs font-semibold tracking-widest mt-0.5">{tr("MOFTAL")}</p>
        <p className="text-blue-200 text-sm mt-1">{tr("Solidarité · Santé · Entraide")}</p>
      </div>

      <div className="max-w-2xl mx-auto px-4 mt-6 space-y-4">

        {/* Erreur profil */}
        {msgErreur && !existe && (
          <div className="bg-white rounded-2xl p-6 text-center shadow-sm border border-red-100">
            <div className="text-4xl mb-3">⚠️</div>
            <p className="text-red-600 font-semibold text-sm">{msgErreur}</p>
          </div>
        )}

        {/* Arbre pas encore assez grand */}
        {!existe && !msgErreur && nbMembres < 3 && (
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-blue-100">
            <div className="text-center mb-4">
              <div className="mb-3 flex justify-center"><LogoArbreFamille size={72} /></div>
              <h2 className="font-bold text-gray-900 text-lg mb-1">{tr("Moftal Pay s'ouvre à 3 membres")}</h2>
              <p className="text-gray-500 text-sm">
                {tr("Votre arbre familial doit rassembler")}{" "}<strong>{tr("3 membres")}</strong>{" "}{tr("pour activer le Moftal Pay.")}
              </p>
            </div>
            <div className="mb-4">
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <span className="text-gray-600">{tr("Membres actuels")}</span>
                <span style={{ color: '#2563eb' }}>{nbMembres} / 3</span>
              </div>
              <div className="w-full h-3 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.min((nbMembres / 3) * 100, 100)}%`, background: 'linear-gradient(90deg,#2563eb,#1e3a5f)' }}
                />
              </div>
              <p className="text-blue-600 text-xs font-bold mt-1.5 text-center">
                {tr("Encore")}{" "}{tr(3 - nbMembres > 1 ? "{n} membres" : "{n} membre", { n: 3 - nbMembres })}{" "}{tr("à inviter dans l'arbre")}
              </p>
            </div>
            <div className="rounded-xl p-3 text-sm space-y-1" style={{ background: '#f0f7ff' }}>
              <p className="font-semibold text-blue-900 text-xs mb-1">{tr("Ce qui s'active à 3 membres :")}</p>
              {CATEGORIES.map(c => (
                <div key={c.key} className="flex items-center gap-2 text-xs text-gray-600">
                  <span>{c.icon}</span>
                  <span>{tr(c.label)} — {c.pct}{tr("% de chaque dépôt")}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Activation en cours */}
        {!existe && !msgErreur && nbMembres >= 3 && (
          <div className="bg-white rounded-2xl p-6 text-center shadow-sm border border-green-100">
            <div className="text-5xl mb-3">⏳</div>
            <h2 className="font-bold text-gray-900 text-lg mb-1">{tr("Activation en cours…")}</h2>
            <p className="text-green-600 font-semibold text-sm mb-2">🎉 {nbMembres}{" "}{tr("membres dans l'arbre")}</p>
            <p className="text-gray-500 text-sm">{tr("Rechargez la page dans quelques instants.")}</p>
          </div>
        )}

        {/* Compte existant */}
        {existe && compte && (
          <>
            {/* ─── Solde caché : seuls les 3 chefs le voient ─── */}
            {!peutVoirBudget && (
              <div className="bg-white rounded-2xl p-6 text-center shadow-sm border border-amber-100">
                <div className="text-5xl mb-3">🔒</div>
                <h2 className="font-bold text-amber-900 text-lg mb-2">{tr("Solde protégé")}</h2>
                <p className="text-amber-700 text-sm">
                  {tr("Seuls les")}{" "}<strong>{tr("3 chefs de la famille")}</strong>{" "}{tr("voient le solde.")}
                </p>
                <p className="text-gray-500 text-xs mt-3">
                  {tr("💵 Vous pouvez déposer de l'argent. Vos reçus restent ici.")}
                </p>
              </div>
            )}

            {/* Solde total (3 chefs seulement) */}
            {peutVoirBudget && compte.soldes && (
              <>
                <div className="rounded-2xl p-6 text-white"
                  style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
                  <p className="text-blue-200 text-sm mb-1 text-center">{tr("Famille")}{" "}{compte.nomFamille}</p>
                  {compte.familyCode && (
                    <div className="flex items-center justify-center gap-2 mb-2">
                      <span className="text-lg">🩸</span>
                      <span className="font-black text-white tracking-widest text-base">{compte.familyCode}</span>
                      {compte.bloodNumber && <span className="text-blue-300 text-xs">{tr("· Sang n°")}{compte.bloodNumber}</span>}
                    </div>
                  )}
                  <p className="font-black text-4xl text-center mb-0.5">
                    {formaterMontant(compte.soldes.total, devise)}
                  </p>
                  {devise.code !== 'GNF' && (
                    <p className="text-blue-300 text-xs text-center mb-1">
                      ≈ {compte.soldes.total.toLocaleString()} FG
                    </p>
                  )}
                  <p className="text-blue-200 text-xs text-center mb-4">{tr("Transferts internes gratuits ·")}{" "}{nbMembres}{" "}{tr("membres")}</p>

                  <div className="grid grid-cols-2 gap-3 mb-4">
                    <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(255,255,255,0.12)' }}>
                      <p className="text-blue-200 text-xs mb-0.5">{tr("Total déposé")}</p>
                      <p className="text-white font-black text-base">{formaterMontant(compte.totalDepose ?? 0, devise)}</p>
                    </div>
                    <div className="rounded-xl p-3 text-center" style={{ background: 'rgba(255,255,255,0.12)' }}>
                      <p className="text-blue-200 text-xs mb-0.5">{tr("Total dépensé")}</p>
                      <p className="text-white font-black text-base">{formaterMontant(compte.totalDepense ?? 0, devise)}</p>
                    </div>
                  </div>

                  <button onClick={() => setShowRepartition(v => !v)}
                    className="w-full py-2.5 rounded-xl text-sm font-bold"
                    style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}>
                    {showRepartition ? tr("▲ Masquer la répartition") : tr("▼ Voir la répartition")}
                  </button>
                </div>

                {/* Répartition */}
                {showRepartition && (
                  <div className="grid grid-cols-1 gap-3">
                    {CATEGORIES.map(cat => (
                      <div key={cat.key} className="bg-white rounded-2xl p-4 flex items-center gap-4 shadow-sm border border-gray-100">
                        <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl flex-shrink-0"
                          style={{ background: cat.color + '18' }}>
                          {cat.icon}
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-gray-900 text-sm">{tr(cat.label)}</span>
                            <span className="text-xs font-bold rounded-full px-2 py-0.5 text-white"
                              style={{ background: cat.color }}>{cat.pct}%</span>
                          </div>
                          <p className="font-black text-lg" style={{ color: cat.color }}>
                            {formaterMontant(compte.soldes?.[cat.key] || 0, devise)}
                          </p>
                          {cat.key === 'reserve' && (
                            <p className="text-xs text-gray-400 mt-0.5">{tr("🔒 Bloqué — vote unanime requis")}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* ─── Administrateurs de l'arbre ─── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <h3 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
                <span>👑</span>{" "}{tr("Chefs de la famille")}
              </h3>
              <p className="text-xs text-blue-600 bg-blue-50 rounded-lg px-3 py-2 mb-3">
                {tr("Les chefs sont désignés depuis l'arbre familial")}
              </p>
              <div className="space-y-2">
                {/* Patriarche en premier — le plus important */}
                <div className="flex items-center gap-3 p-3 rounded-xl border border-amber-200" style={{ background: '#fff8e6' }}>
                  <span className="text-xl">🦁</span>
                  <div className="flex-1">
                    <p className="font-bold text-sm text-amber-900">{tr("Patriarche")}</p>
                    <p className="text-xs text-gray-500">{tr("Le plus âgé · Chef à vie · Premier responsable")}</p>
                  </div>
                  {compte.conseillerNom
                    ? <span className="text-xs font-bold text-amber-700 bg-amber-100 rounded-full px-2 py-0.5">{compte.conseillerNom}</span>
                    : <span className="text-xs text-gray-400 italic">{tr("Non désigné")}</span>}
                </div>
                <div className="flex items-center gap-3 p-3 rounded-xl" style={{ background: '#f0f7ff' }}>
                  <span className="text-xl">🎙️</span>
                  <div className="flex-1">
                    <p className="font-bold text-sm text-blue-900">{tr("Porte-parole")}</p>
                    <p className="text-xs text-gray-500">{tr("Élu par la famille · Remplaçable")}</p>
                  </div>
                  {compte.gerant1
                    ? <span className="text-xs font-bold text-blue-700 bg-blue-100 rounded-full px-2 py-0.5">#{compte.gerant1}</span>
                    : <span className="text-xs text-gray-400 italic">{tr("Non désigné")}</span>}
                </div>
                <div className="flex items-center gap-3 p-3 rounded-xl" style={{ background: '#f0f7ff' }}>
                  <span className="text-xl">🤲</span>
                  <div className="flex-1">
                    <p className="font-bold text-sm text-blue-900">{tr("Délégué")}</p>
                    <p className="text-xs text-gray-500">{tr("Élu par la famille · Remplaçable")}</p>
                  </div>
                  {compte.gerant2
                    ? <span className="text-xs font-bold text-blue-700 bg-blue-100 rounded-full px-2 py-0.5">#{compte.gerant2}</span>
                    : <span className="text-xs text-gray-400 italic">{tr("Non désigné")}</span>}
                </div>
              </div>
              {compte.estAdmin && (
                <p className="mt-3 text-center text-xs font-bold text-green-700 bg-green-50 rounded-lg px-3 py-1.5">
                  {tr("✅ Vous êtes administrateur de ce compte")}
                </p>
              )}
              {compte.estAdmin && <div className="mt-3"><PresenterPersonne /></div>}
            </div>

            {/* ─── Formulaire dépôt (tous les membres) ─── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <h3 className="font-bold text-gray-900 mb-1">{tr("💵 Faire un dépôt")}</h3>
              <p className="text-xs text-gray-400 mb-3">
                {tr("Réparti automatiquement : 20% réserve · 40% santé · 20% nourriture · 5% urgence · 15% projet")}
              </p>
              <div className="flex gap-3">
                <input
                  type="number"
                  value={montantDepot}
                  onChange={e => setMontantDepot(e.target.value)}
                  placeholder={tr("Montant en GNF (min 1 000)")}
                  min="1000"
                  className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
                <button onClick={deposer}
                  className="px-5 py-2.5 rounded-xl text-white font-bold text-sm disabled:opacity-50"
                  style={{ background: 'linear-gradient(135deg,#1a8f1a,#156315)' }}>
                  {tr("Déposer")}
                </button>
              </div>
            </div>

            {/* ─── Payer une clinique/hôpital vérifié (admins, budget santé) ─── */}
            {compte.estAdmin && peutVoirBudget && (
              <>
                <button
                  onClick={() => { setShowPayerPro(!showPayerPro); setShowAcheterRiz(false); }}
                  className="w-full py-3 rounded-2xl text-white font-bold text-sm"
                  style={{ background: 'linear-gradient(135deg,#0ea5e9,#2563eb)' }}>
                  {showPayerPro ? tr("✕ Annuler") : tr("🏥 Payer une clinique / hôpital")}
                </button>

                {showPayerPro && (
                  <div className="bg-white rounded-2xl p-5 shadow-sm border border-blue-100 space-y-3">
                    <h3 className="font-bold text-gray-900">{tr("Paiement vers une clinique")}</h3>
                    <p className="text-xs text-blue-700 font-semibold bg-blue-50 rounded-lg px-3 py-2">
                      {tr("💸 Transfert interne")}{" "}<strong>{tr("100% gratuit")}</strong>{" "}{tr("· Budget santé :")}{" "}{(compte.soldes?.sante ?? 0).toLocaleString()} FG
                    </p>

                    {/* Recherche */}
                    <div>
                      <label className="text-xs font-bold text-gray-600 block mb-1">
                        {tr("Chercher une clinique / hôpital vérifié")}
                      </label>
                      <input
                        type="text"
                        value={rechercheProQ}
                        onChange={e => rechercherPros(e.target.value)}
                        placeholder={tr("Tapez le nom (min 2 caractères)...")}
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                      />
                    </div>

                    {/* Résultats de recherche */}
                    {proResults.length > 0 && !proSelectionne && (
                      <div className="rounded-xl border border-gray-100 overflow-hidden divide-y divide-gray-50">
                        {proResults.map(pro => (
                          <button
                            key={pro.id}
                            onClick={() => { setProSelectionne(pro); setProResults([]); }}
                            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-blue-50 text-left transition-colors">
                            <div className="w-9 h-9 rounded-xl overflow-hidden flex-shrink-0 bg-gray-100 flex items-center justify-center text-lg">
                              <LogoEtablissement src={pro.photo} name={pro.name} type="clinic" fontSize={16} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-bold text-gray-800 truncate">{pro.name}</p>
                              <p className="text-xs text-gray-400">{tr("Santé ·")}{" "}{pro.city || ''}</p>
                            </div>
                            <span className="text-blue-500 text-xs font-bold">{tr("Choisir →")}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {rechercheProQ.length >= 2 && proResults.length === 0 && !proSelectionne && (
                      <p className="text-xs text-gray-400 text-center py-2">{tr("Aucune clinique Moftal trouvée pour \"")}{rechercheProQ}"</p>
                    )}

                    {/* Pro sélectionné */}
                    {proSelectionne && (
                      <div className="flex items-center gap-3 p-3 rounded-xl bg-blue-50 border border-blue-200">
                        <div className="w-10 h-10 rounded-xl overflow-hidden flex-shrink-0 bg-white flex items-center justify-center text-xl">
                          <LogoEtablissement src={proSelectionne.photo} name={proSelectionne.name} type="clinic" fontSize={18} />
                        </div>
                        <div className="flex-1">
                          <p className="text-sm font-black text-blue-900">{proSelectionne.name}</p>
                          <p className="text-xs text-blue-600">{proSelectionne.city || ''}</p>
                        </div>
                        <button onClick={() => { setProSelectionne(null); setRechercheProQ(''); }}
                          className="text-xs text-red-400 hover:text-red-600 font-bold">✕</button>
                      </div>
                    )}

                    {/* Montant */}
                    <div>
                      <label className="text-xs font-bold text-gray-600 block mb-1">{tr("Montant (GNF)")}</label>
                      <input
                        type="number" min="100" step="100"
                        value={montantPayerPro}
                        onChange={e => setMontantPayerPro(e.target.value)}
                        placeholder="Ex: 500000"
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                      />
                    </div>

                    {/* Description */}
                    <div>
                      <label className="text-xs font-bold text-gray-600 block mb-1">{tr("Motif (optionnel)")}</label>
                      <input
                        type="text"
                        value={descriptionPayerPro}
                        onChange={e => setDescriptionPayerPro(e.target.value)}
                        placeholder={tr("Ex: Consultation médicale Aminata")}
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                      />
                    </div>

                    <button
                      onClick={payerPro}
                      disabled={loadingPayerPro || !proSelectionne}
                      className="w-full py-3 rounded-xl text-white font-bold text-sm disabled:opacity-50 transition-all"
                      style={{ background: 'linear-gradient(135deg,#0ea5e9,#2563eb)' }}>
                      {loadingPayerPro ? tr("Traitement...") : trHors("💸 Envoyer {a} → {b}", { a: montantPayerPro ? parseInt(montantPayerPro).toLocaleString() + ' FG' : '', b: proSelectionne?.name || '...' })}
                    </button>
                  </div>
                )}
              </>
            )}

            {/* ─── Acheter du riz auprès de l'admin (budget nourriture) ─── */}
            {compte.estAdmin && peutVoirBudget && (
              <>
                <button
                  onClick={() => { setShowAcheterRiz(!showAcheterRiz); setShowPayerPro(false); }}
                  className="w-full py-3 rounded-2xl text-white font-bold text-sm"
                  style={{ background: 'linear-gradient(135deg,#d97706,#92400e)' }}>
                  {showAcheterRiz ? tr("✕ Annuler") : tr("🌾 Acheter du riz")}
                </button>

                {showAcheterRiz && (
                  <div className="bg-white rounded-2xl p-5 shadow-sm border border-amber-100 space-y-3">
                    <h3 className="font-bold text-gray-900">{tr("Achat de riz")}</h3>
                    <p className="text-xs text-amber-700 font-semibold bg-amber-50 rounded-lg px-3 py-2">
                      {tr("🌾 Vendu directement par l'administrateur · Budget alimentation :")}{" "}{(compte.soldes?.nourriture ?? 0).toLocaleString()} FG
                    </p>

                    {!rizInfo || !rizInfo.disponible ? (
                      <p className="text-sm text-gray-500 text-center py-3">
                        {tr("Le riz n'est pas disponible pour le moment. Réessayez plus tard.")}
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between rounded-xl bg-amber-50 border border-amber-100 px-4 py-3">
                          <span className="text-sm font-semibold text-amber-900">{tr("Prix par sac")}</span>
                          <span className="font-black text-amber-900">{Number(rizInfo.prixParSac).toLocaleString()} GNF</span>
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-600 block mb-1">{tr("Nombre de sacs")}</label>
                          <input
                            type="number" min="1" step="1"
                            value={nombreSacs}
                            onChange={e => setNombreSacs(e.target.value)}
                            placeholder="Ex: 2"
                            className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-amber-400"
                          />
                        </div>
                        {nombreSacs && parseInt(nombreSacs) > 0 && (
                          <p className="text-sm text-gray-600 text-center">
                            {tr("Total :")}{" "}<strong>{(parseInt(nombreSacs) * Number(rizInfo.prixParSac)).toLocaleString()} GNF</strong>
                          </p>
                        )}
                        <button
                          onClick={acheterRiz}
                          disabled={loadingRiz || !nombreSacs || parseInt(nombreSacs) < 1}
                          className="w-full py-3 rounded-xl text-white font-bold text-sm disabled:opacity-50 transition-all"
                          style={{ background: 'linear-gradient(135deg,#d97706,#92400e)' }}>
                          {loadingRiz ? tr("Traitement...") : tr("Confirmer la commande")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}

            {/* ─── Historique : tout pour les 3 chefs, ses propres dépôts pour les autres ─── */}
            {transactions.length > 0 && (
              <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h3 className="font-bold text-gray-900 mb-3">{peutVoirBudget ? tr("Historique récent") : tr("🧾 Mes dépôts")}</h3>
                <div className="space-y-3">
                  {transactions.map(t => (
                    <div key={t.id} className="flex items-start gap-3 pb-3 border-b border-gray-50 last:border-0">
                      <div className="text-2xl">{t.type === 'depot' ? '⬆️' : '⬇️'}</div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-gray-900 text-sm">{tr(TYPE_MAP[t.type] || t.type)}</span>
                          <span className={`font-black text-sm ${t.type === 'depot' ? 'text-green-600' : 'text-red-500'}`}>
                            {t.type === 'depot' ? '+' : '-'}{formaterMontant(t.montant, devise)}
                          </span>
                        </div>
                        {t.acteurNom && <p className="text-xs text-gray-400">{tr("par")}{" "}{t.acteurNom}</p>}
                        {t.beneficiaireNom && <p className="text-xs text-gray-500">→ {t.beneficiaireNom}</p>}
                        {t.description && <p className="text-xs text-gray-400">{t.description}</p>}
                        <div className="flex items-center justify-between mt-0.5">
                          <p className="text-xs text-gray-300">
                            {new Date(t.date).toLocaleDateString(localeDate(), { day: '2-digit', month: 'short', year: 'numeric' })}
                          </p>
                          {/* Bouton reçu sur chaque transaction */}
                          <button
                            onClick={() => setReçu({
                              id: t.id,
                              type: t.type,
                              montant: t.montant,
                              date: t.date,
                              acteurNom: t.acteurNom,
                              beneficiaireNom: t.beneficiaireNom,
                              beneficiaireContact: t.beneficiaireContact,
                              description: t.description,
                              nomFamille: compte.nomFamille,
                              repartition: t.repartition,
                            })}
                            className="text-xs text-blue-600 underline"
                          >
                            {tr("🧾 Reçu")}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Démarches administratives — Mairie */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-blue-100">
          <div className="flex items-center gap-3 mb-3">
            <div className="text-3xl">🏛️</div>
            <div>
              <h3 className="font-bold text-gray-900 text-base">{tr("Mairie de votre commune")}</h3>
              <p className="text-gray-500 text-xs">{tr("Actes de naissance, mariage, résidence…")}</p>
            </div>
          </div>
          <p className="text-gray-600 text-sm mb-4">
            {tr("Prenez rendez-vous à la mairie pour obtenir les papiers officiels de votre famille.")}
          </p>
          <button
            onClick={() => navigate('/mairie', { state: { depuis: 'famille' } })}
            className="w-full py-3 rounded-xl font-bold text-sm text-white"
            style={{ background: 'linear-gradient(135deg,#1e3a8a,#2563eb)' }}
          >
            {tr("🏛️ Prendre rendez-vous à la mairie")}
          </button>
        </div>

        <button onClick={() => navigate(-1)}
          className="w-full py-3 rounded-2xl text-blue-700 font-semibold text-sm bg-white border border-blue-100 shadow-sm whitespace-nowrap shrink-0">
          {tr("← Retour")}
        </button>
      </div>
    </div>
  );
}
