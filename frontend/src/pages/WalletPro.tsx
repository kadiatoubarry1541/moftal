import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSessionUser } from '../utils/auth';
import { nomSecteur } from '../utils/typesPro';
import PaymentModal from '../components/PaymentModal';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5002';

interface CompteMoftalPayPro {
  id: string;
  proAccountId: string;
  nomPro: string;
  typePro: string;
  solde: number;
  totalRecu: number;
  totalRetire: number;
  orangeMoneyNumero: string | null;
  isActive: boolean;
}

interface Transaction {
  id: string;
  type: string;
  montant: number;
  description: string | null;
  payeurNom: string | null;
  statut: string;
  fedapayRef: string | null;
  createdAt: string;
}

const TYPE_FR: Record<string, string> = {
  depot: 'Dépôt',
  paiement_interne: 'Paiement famille',
  retrait: 'Retrait Orange Money',
};

const TYPE_ICON: Record<string, string> = {
  depot: '⬆️',
  paiement_interne: '💸',
  retrait: '⬇️',
};

const STATUT_COLOR: Record<string, string> = {
  confirme: 'text-green-600',
  en_attente: 'text-amber-500',
  echoue: 'text-red-500',
};

export default function WalletPro() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const user = getSessionUser();
  const token = localStorage.getItem('token');

  const [wallet, setWallet] = useState<CompteMoftalPayPro | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [restricted, setRestricted] = useState(false);

  // Propriétaire de plusieurs établissements : chacun a son Moftal Pay
  const [comptes, setComptes] = useState<{ id: string; nom: string }[]>([]);
  const [compteChoisi, setCompteChoisi] = useState(new URLSearchParams(window.location.search).get('compte') || '');

  // Retrait
  const [showRetrait, setShowRetrait] = useState(false);
  const [montantRetrait, setMontantRetrait] = useState('');
  const [numeroOM, setNumeroOM] = useState('');
  const [retraitLoading, setRetraitLoading] = useState(false);
  const [retraitMsg, setRetraitMsg] = useState('');

  // Dépôt (recharger son propre wallet pro via Djomy)
  const [showDepot, setShowDepot] = useState(false);
  const [montantDepot, setMontantDepot] = useState('');
  const [showDepotPayment, setShowDepotPayment] = useState(false);

  useEffect(() => {
    if (!user || !token) { navigate('/login'); return; }
    charger();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  async function charger(compte = compteChoisi) {
    setLoading(true);
    setError('');
    const suite = compte ? `?compte=${encodeURIComponent(compte)}` : '';
    try {
      const [wRes, tRes] = await Promise.all([
        fetch(`${API}/api/moftal-pay/mon-moftal-pay-pro${suite}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API}/api/moftal-pay/mes-transactions${suite}`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const wData = await wRes.json();
      const tData = await tRes.json();
      if (wData.success) { setWallet(wData.comptePro); setComptes(wData.comptes || []); }
      else if (wData.restricted) setRestricted(true);
      else setError(trHors(wData.message || 'Impossible de charger le Moftal Pay Pro'));
      if (tData.success) setTransactions(tData.transactions || []);
    } catch {
      setError(tr("Erreur de connexion au serveur"));
    } finally {
      setLoading(false);
    }
  }

  async function demanderRetrait(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet?.proAccountId) {
      setRetraitMsg(trHors('Compte professionnel introuvable.'));
      return;
    }
    setRetraitLoading(true);
    setRetraitMsg('');
    try {
      const r = await fetch(`${API}/api/withdrawal-requests`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proAccountId: wallet.proAccountId,
          montant: parseInt(montantRetrait),
          coordonneesPaiement: numeroOM || wallet.orangeMoneyNumero || undefined,
        }),
      });
      const d = await r.json();
      if (d.success) {
        setRetraitMsg(trHors(d.message || 'Demande de retrait envoyée avec succès'));
        setMontantRetrait('');
        setNumeroOM('');
        charger();
      } else {
        setRetraitMsg(trHors(d.message || 'Erreur lors du retrait'));
      }
    } catch {
      setRetraitMsg(trHors('Erreur de connexion'));
    } finally {
      setRetraitLoading(false);
    }
  }

  function initierDepot(e: React.FormEvent) {
    e.preventDefault();
    const montant = parseInt(montantDepot);
    if (!montant || montant < 1000) { alert(tr("Montant minimum : 1 000 GNF")); return; }
    setShowDepotPayment(true);
  }

  function onDepotSuccess() {
    setShowDepotPayment(false);
    setMontantDepot('');
    charger();
  }

  const fmt = (n: number) => n.toLocaleString('fr-GN') + ' FG';

  if (loading) return (
    <div className="relative min-h-screen flex items-center justify-center bg-gray-50">
      <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
      <div className="text-center">
        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-gray-500 text-sm">{tr("Chargement de votre Moftal Pay Pro...")}</p>
      </div>
    </div>
  );

  if (restricted) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="bg-white rounded-2xl shadow p-8 text-center max-w-sm w-full">
        <div className="text-5xl mb-3">💳</div>
        <p className="text-indigo-700 font-black text-lg mb-2">{tr("Moftal Pay")}</p>
        <p className="text-gray-600 text-sm mb-3">
          {tr("Moftal Pay fait partie de la formule")}{" "}<strong>{tr("Visibilité + Gestion Interne")}</strong>.
        </p>
        <p className="text-gray-400 text-xs mb-5">
          {tr("Vous pouvez changer de formule dans votre Espace Pro, onglet Paramètres.")}
        </p>
        <button
          onClick={() => navigate(-1)}
          className="w-full py-3 rounded-xl font-bold text-white text-sm whitespace-nowrap shrink-0"
          style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
          {tr("← Retour")}
        </button>
      </div>
    </div>
  );

  if (error) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="bg-white rounded-2xl shadow p-8 text-center max-w-sm w-full">
        <div className="text-4xl mb-3">⚠️</div>
        <p className="text-red-600 font-bold mb-2">{tr("Accès refusé")}</p>
        <p className="text-gray-500 text-sm mb-4">{trHors(error)}</p>
        <p className="text-gray-400 text-xs mb-4">
          {tr("Seuls les comptes professionnels enregistrés sur Moftal peuvent accéder à Moftal Pay.")}
        </p>
        <button
          onClick={() => navigate('/inscription-pro')}
          className="w-full py-3 rounded-xl font-bold text-white text-sm"
          style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
          {tr("Créer un compte professionnel")}
        </button>
        <BoutonRetour className="mt-3" />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      {/* Header */}
      <div className="px-4 pt-6 pb-4" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
        <div className="max-w-lg mx-auto">
          <div className="flex items-center gap-3 mb-4">
            <button onClick={() => navigate(-1)} className="text-white/70 hover:text-white text-sm whitespace-nowrap shrink-0">{tr("← Retour")}</button>
          </div>
          {comptes.length > 1 && (
            <select
              value={wallet?.proAccountId || ''}
              onChange={(e) => { setCompteChoisi(e.target.value); charger(e.target.value); }}
              aria-label={tr("Choisir l'établissement")}
              className="w-full mb-4 px-3 py-2.5 rounded-xl bg-white text-gray-900 text-sm font-semibold"
            >
              {comptes.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          )}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 break-words">
              <p className="text-blue-200 text-xs font-semibold tracking-wide uppercase">{tr("Moftal Pay Pro")}</p>
              <h1 className="text-white font-black text-xl leading-tight mt-0.5">
                {wallet?.nomPro || 'Moftal Pay Pro'}
              </h1>
              <p className="text-blue-300 text-xs mt-0.5">{wallet ? nomSecteur(wallet.typePro) : ''}</p>
            </div>
            <div className="w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center text-2xl"
              style={{ background: 'rgba(255,255,255,0.15)' }}>
              💼
            </div>
          </div>

          {/* Solde principal */}
          <div className="mt-5 rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.12)' }}>
            <p className="text-blue-200 text-xs mb-1">{tr("Solde disponible")}</p>
            <p className="text-white font-black text-3xl">{fmt(wallet?.solde || 0)}</p>
            <div className="flex gap-4 mt-3">
              <div>
                <p className="text-blue-300 text-xs">{tr("Total reçu")}</p>
                <p className="text-white font-bold text-sm">{fmt(wallet?.totalRecu || 0)}</p>
              </div>
              <div>
                <p className="text-blue-300 text-xs">{tr("Total retiré")}</p>
                <p className="text-white font-bold text-sm">{fmt(wallet?.totalRetire || 0)}</p>
              </div>
            </div>
          </div>

          {/* Boutons d'action */}
          <div className="flex flex-wrap gap-3 mt-4">
            <button
              onClick={() => { setShowDepot(!showDepot); setShowRetrait(false); }}
              className="flex-1 py-2.5 rounded-xl font-bold text-sm transition-all"
              style={{ background: showDepot ? '#fff' : 'rgba(255,255,255,0.2)', color: showDepot ? '#1e3a5f' : '#fff' }}>
              {tr("⬆️ Déposer")}
            </button>
            <button
              onClick={() => { setShowRetrait(!showRetrait); setShowDepot(false); }}
              className="flex-1 py-2.5 rounded-xl font-bold text-sm transition-all"
              style={{ background: showRetrait ? '#fff' : 'rgba(255,255,255,0.2)', color: showRetrait ? '#1e3a5f' : '#fff' }}>
              {tr("⬇️ Retirer")}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-4 mt-5 space-y-4">

        {/* Formulaire Dépôt */}
        {showDepot && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <h3 className="font-bold text-gray-800 mb-1">{tr("Déposer de l'argent")}</h3>
            <p className="text-gray-400 text-xs mb-4">
              {tr("Rechargez votre wallet via Orange Money, MTN MoMo ou carte bancaire.")}
            </p>
            <form onSubmit={initierDepot} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-gray-600 block mb-1">{tr("Montant (FG)")}</label>
                <input
                  type="number" min="1000" step="1000" required
                  value={montantDepot} onChange={e => setMontantDepot(e.target.value)}
                  placeholder="Ex: 50000"
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
                <p className="text-xs text-gray-400 mt-1">{tr("Minimum : 1 000 FG")}</p>
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl font-bold text-white text-sm disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
                {tr("⬆️ Payer →")}
              </button>
            </form>
          </div>
        )}

        {/* Formulaire Retrait */}
        {showRetrait && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <h3 className="font-bold text-gray-800 mb-1">{tr("Retirer vers Orange Money")}</h3>
            <p className="text-gray-400 text-xs mb-4">
              {tr("Votre demande sera examinée par un administrateur avant l'envoi de l'argent.")}
            </p>
            <form onSubmit={demanderRetrait} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-gray-600 block mb-1">{tr("Montant à retirer (FG)")}</label>
                <input
                  type="number" min="100000" step="1000" required
                  value={montantRetrait} onChange={e => setMontantRetrait(e.target.value)}
                  placeholder="Ex: 100000"
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 block mb-1">
                  {tr("Numéro Orange Money")}{" "}{wallet?.orangeMoneyNumero ? tr("(enregistré : {n})", { n: wallet.orangeMoneyNumero }) : tr("(non enregistré)")}
                </label>
                <input
                  type="tel"
                  value={numeroOM} onChange={e => setNumeroOM(e.target.value)}
                  placeholder={wallet?.orangeMoneyNumero || 'Ex: 628000000'}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
                <p className="text-xs text-gray-400 mt-1">{tr("Laissez vide pour utiliser le numéro enregistré.")}</p>
              </div>
              {retraitMsg && (
                <div className={`rounded-xl px-4 py-3 text-sm font-bold ${
                  retraitMsg.includes('succès') || retraitMsg.includes('initié') ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'
                }`}>
                  {tr(retraitMsg)}
                </div>
              )}
              <button
                type="submit" disabled={retraitLoading}
                className="w-full py-3 rounded-xl font-bold text-white text-sm disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
                {retraitLoading ? tr("Traitement...") : tr("⬇️ Demander le retrait")}
              </button>
            </form>
          </div>
        )}

        {/* Info paiements internes */}
        <div className="rounded-2xl p-4 border border-blue-100" style={{ background: 'linear-gradient(135deg,#eff6ff,#dbeafe)' }}>
          <div className="flex items-start gap-3">
            <span className="text-2xl">💸</span>
            <div>
              <p className="font-bold text-blue-900 text-sm">{tr("Paiements internes — Gratuits")}</p>
              <p className="text-blue-700 text-xs mt-0.5 leading-relaxed">
                {tr("Les familles Moftal peuvent vous payer directement depuis leur Moftal Pay familial. Ces transferts sont")}{" "}<strong>{tr("100% gratuits")}</strong>{" "}{tr("et instantanés.")}
              </p>
            </div>
          </div>
        </div>

        {/* Historique des transactions */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
          <div className="px-5 py-4 border-b border-gray-50">
            <h3 className="font-bold text-gray-800">{tr("Historique des transactions")}</h3>
          </div>
          {transactions.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-4xl mb-2">📭</p>
              <p className="text-gray-400 text-sm">{tr("Aucune transaction pour le moment.")}</p>
              <p className="text-gray-300 text-xs mt-1">{tr("Les dépôts et paiements apparaîtront ici.")}</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {transactions.map(t => {
                const isEntrant = t.type !== 'retrait';
                return (
                  <div key={t.id} className="px-5 py-3 flex items-start gap-3">
                    <span className="text-lg flex-shrink-0 mt-0.5">{TYPE_ICON[t.type] || '💳'}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-gray-700 truncate">
                          {TYPE_FR[t.type] || t.type}
                        </span>
                        <span className={`text-sm font-black flex-shrink-0 ${isEntrant ? 'text-green-600' : 'text-red-500'}`}>
                          {isEntrant ? '+' : '-'}{t.montant.toLocaleString()} FG
                        </span>
                      </div>
                      {t.payeurNom && (
                        <p className="text-xs text-gray-400">De : {t.payeurNom}</p>
                      )}
                      {t.description && (
                        <p className="text-xs text-gray-300 italic truncate">{t.description}</p>
                      )}
                      <div className="flex items-center justify-between mt-0.5">
                        <span className={`text-xs font-semibold ${STATUT_COLOR[t.statut] || 'text-gray-400'}`}>
                          {t.statut === 'confirme' ? tr("✓ Confirmé") : t.statut === 'en_attente' ? tr("⏳ En attente") : tr("✗ Échoué")}
                        </span>
                        <span className="text-xs text-gray-300">
                          {new Date(t.createdAt).toLocaleDateString(localeDate(), { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Lien vers mon espace pro */}
        <button
          onClick={() => navigate('/mon-espace-pro')}
          className="w-full py-3 rounded-xl border-2 border-gray-200 font-semibold text-sm text-gray-500 hover:bg-gray-50 transition-all whitespace-nowrap shrink-0">
          {tr("← Retour à mon espace professionnel")}
        </button>
      </div>

      <PaymentModal
        isOpen={showDepotPayment}
        onClose={() => setShowDepotPayment(false)}
        onSuccess={onDepotSuccess}
        amount={parseInt(montantDepot) || 0}
        purpose="wallet_depot_pro"
        relatedId={`${parseInt(montantDepot) || 0}:${wallet?.proAccountId || ''}`}
        description="Dépôt Moftal Pay Pro"
      />
    </div>
  );
}
