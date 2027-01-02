import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { config } from '../config/api';
import PaymentModal from '../components/PaymentModal';
import ErreurChargement from '../components/ErreurChargement';
import { ActivityIcon } from '../components/ActivityIconBadge';
import { getSessionUser, isAdmin, type UserData } from '../utils/auth';
import { ACTIVITY_ICONS, isActivityBlocked } from '../utils/activityIcons';
import { useTraduction, trHors } from '../i18n/traduction';
import BoutonRetour from '../components/BoutonRetour';

const API = config.API_BASE_URL || 'http://localhost:5002/api';

interface Outil {
  id: string;
  nom: string;
  description: string;
  lien: string | null;
  metier: string;
  authorName: string;
  /** Vrai si l'outil parle d'un métier de la personne */
  monMetier: boolean;
}

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` });
const metiersDe = (u: UserData | null) =>
  [u?.activite1, u?.activite2, u?.activite3].filter((a): a is string => typeof a === 'string' && !!a && !isActivityBlocked(a));
const sansAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Outils de travail : une seule liste, pour aider chacun à travailler plus vite.
 * Les outils des métiers de la personne d'abord, puis tous les autres
 * (ordre donné par le serveur : GET /activities/outils).
 */
export default function Activite({ embedded = false }: { embedded?: boolean } = {}) {
  const { tr } = useTraduction();
  const navigate = useNavigate();
  const [user, setUser] = useState<UserData | null>(() => getSessionUser());
  const [outils, setOutils] = useState<Outil[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState(false);
  const [recherche, setRecherche] = useState('');

  // Partage d'un outil (pass Info Moftal)
  const [formOuvert, setFormOuvert] = useState(false);
  const [form, setForm] = useState({ nom: '', lien: '', description: '', metier: '' });
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState('');
  const [acces, setAcces] = useState<boolean | null>(null);
  const [prix, setPrix] = useState<{ mois: number; an: number } | null>(null);
  const [choixPass, setChoixPass] = useState(false);
  const [periode, setPeriode] = useState<'mois' | 'an' | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const res = await fetch(`${API}/activities/outils`, { headers: entetes() });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setOutils((data.outils || []).filter((o: Outil) => !isActivityBlocked(o.metier || '')));
      setErreur(false);
    } catch {
      setErreur(true);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    if (!getSessionUser()) { navigate('/login'); return; }
    void charger();
    // Métiers à jour : la session du téléphone peut être ancienne
    fetch(`${API}/auth/me`, { headers: entetes() }).then(r => r.json())
      .then(d => { if (d?.success && d.user) setUser(d.user); }).catch(() => {});
    fetch(`${API}/payment/acces-outils`, { headers: entetes() }).then(r => r.json())
      .then(d => setAcces(!!d.aAcces)).catch(() => setAcces(false));
    fetch(`${API}/payment/prix-outils`, { headers: entetes() }).then(r => r.json())
      .then(d => { if (d.success) setPrix({ mois: d.mois, an: d.an }); }).catch(() => {});
  }, [navigate, charger]);

  const mesMetiers = useMemo(() => metiersDe(user), [user]);
  // L'admin peut proposer un outil pour n'importe quel métier
  const metiersPossibles = useMemo(() => {
    if (!isAdmin(user)) return mesMetiers;
    return [...new Set([...mesMetiers, ...Object.keys(ACTIVITY_ICONS).filter(m => !isActivityBlocked(m)).sort((a, b) => a.localeCompare(b, 'fr'))])];
  }, [user, mesMetiers]);
  const metierChoisi = form.metier || metiersPossibles[0] || '';

  // Outils de Moftal, utiles à tous les métiers
  const outilsMoftal = [
    { chemin: '/info-wallou', icone: '📋', nom: 'Info Moftal', description: tr("Créez des carreaux d'information avec photo, vidéo et audio") },
    { chemin: '/professeur-ia', icone: '🤖', nom: 'IA Education Moftal', description: tr("Posez vos questions en français, math et biologie, l'IA vous aide pas à pas.") },
  ];

  const mots = sansAccents(recherche).split(/\s+/).filter(Boolean);
  const trouve = (...textes: string[]) => { const t = sansAccents(textes.join(' ')); return mots.every(m => t.includes(m)); };
  const visibles = outils.filter(o => trouve(o.nom, o.description, o.metier));
  const moftalVisibles = outilsMoftal.filter(o => trouve(o.nom, o.description));

  const partager = async () => {
    setMessage('');
    if (acces === false && !isAdmin(user)) { setChoixPass(true); return; }
    const lien = /^https?:\/\//i.test(form.lien.trim()) ? form.lien.trim() : `https://${form.lien.trim()}`;
    try {
      if (/\s/.test(lien) || !new URL(lien).hostname.includes('.')) throw new Error();
    } catch {
      setMessage(tr("Ce lien n'est pas valide."));
      return;
    }
    setEnvoi(true);
    try {
      const json = { ...entetes(), 'Content-Type': 'application/json' };
      const pays = String(user?.pays || user?.lieuResidence1 || '');
      // Le serveur rend le groupe existant de ce métier, ou le crée
      const g = await fetch(`${API}/activities/groups`, {
        method: 'POST', headers: json,
        body: JSON.stringify({ name: `${metierChoisi}${pays ? ` — ${pays}` : ''}`, activity: metierChoisi, pays }),
      }).then(r => r.json());
      if (!g.success || !g.group) throw new Error(g.message);
      const content = [form.nom.trim(), form.description.trim(), lien].filter(Boolean).join(' — ');
      const r = await fetch(`${API}/activities/groups/${g.group.id}/messages`, {
        method: 'POST', headers: json, body: JSON.stringify({ content, messageType: 'text', category: 'outil' }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.message);
      setForm({ nom: '', lien: '', description: '', metier: '' });
      setFormOuvert(false);
      await charger();
    } catch (e) {
      setMessage((e instanceof Error && e.message) || tr("L'outil n'a pas été enregistré. Vérifiez votre connexion et réessayez."));
    } finally {
      setEnvoi(false);
    }
  };

  const carte = 'flex items-center gap-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3 shadow-sm';
  const bouton = 'flex-shrink-0 inline-flex items-center bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg';
  const champ = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 text-sm';

  const carteOutil = (o: Outil) => (
    <li key={o.id} className={carte}>
      <span className={`w-11 h-11 flex-shrink-0 rounded-lg flex items-center justify-center ${o.monMetier ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
        <ActivityIcon name={o.metier} size={22} />
      </span>
      <div className="flex-1 min-w-0">
        <h3 className="font-bold text-gray-900 dark:text-gray-100 text-sm break-words">{o.nom}</h3>
        {o.description && <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 break-words">{o.description}</p>}
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
          <strong className={o.monMetier ? 'text-amber-700 dark:text-amber-400' : ''}>{o.metier}</strong>
          {o.authorName && ` · ${o.authorName}`}
        </p>
      </div>
      {o.lien && <a href={o.lien} target="_blank" rel="noopener noreferrer" className={bouton}>{tr('Ouvrir')}</a>}
    </li>
  );

  return (
    <div className={embedded ? 'bg-gray-50 dark:bg-gray-900' : 'min-h-screen bg-gray-50 dark:bg-gray-900'}>
      <div className="max-w-3xl mx-auto px-4 py-4 space-y-3">
        {!embedded && <BoutonRetour />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">🛠️ {tr('Outils de travail')}</h1>
            {mesMetiers.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400 font-medium">{mesMetiers.join(' · ')}</p>}
          </div>
          {metiersPossibles.length > 0 && (
            <button onClick={() => setFormOuvert(o => !o)} aria-expanded={formOuvert}
              className="flex-shrink-0 px-3 py-2 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 text-sm font-semibold">
              {formOuvert ? tr('Fermer') : `➕ ${tr('Partager un outil')}`}
            </button>
          )}
        </div>

        {formOuvert && (
          <form onSubmit={e => { e.preventDefault(); void partager(); }} className="bg-white dark:bg-gray-800 border border-blue-200 rounded-xl p-3 space-y-2">
            <input required maxLength={120} value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })}
              placeholder={tr("Nom de l'outil")} aria-label={tr("Nom de l'outil")} className={champ} />
            <input required value={form.lien} onChange={e => setForm({ ...form, lien: e.target.value })} inputMode="url"
              placeholder={tr("Lien de l'outil (https://...)")} aria-label={tr("Lien de l'outil (https://...)")} className={champ} />
            <input maxLength={300} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder={tr('À quoi il sert (facultatif)')} aria-label={tr('À quoi il sert (facultatif)')} className={champ} />
            <select value={metierChoisi} onChange={e => setForm({ ...form, metier: e.target.value })} aria-label={tr('Métier concerné')} className={champ}>
              {metiersPossibles.map(m => <option key={m} value={m}>{tr(m)}</option>)}
            </select>
            {message && <p role="alert" className="text-sm text-red-700">{trHors(message)}</p>}
            <button type="submit" disabled={envoi} className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg disabled:opacity-50">
              {envoi ? tr('Chargement...') : tr('Partager un outil')}
            </button>
          </form>
        )}

        <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)}
          placeholder={`🔍 ${tr('Rechercher un outil')}`} aria-label={tr('Rechercher un outil')} className={`${champ} !py-3`} />

        <ErreurChargement visible={erreur} onRetry={() => void charger()} />

        <ul className="space-y-2">
          {visibles.filter(o => o.monMetier).map(carteOutil)}
          {moftalVisibles.map(o => (
            <li key={o.chemin} className={carte}>
              <span className="w-11 h-11 flex-shrink-0 rounded-lg flex items-center justify-center bg-blue-50 text-2xl" aria-hidden>{o.icone}</span>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-900 dark:text-gray-100 text-sm">{o.nom}</h3>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">{o.description}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1"><strong>{tr('Tous les métiers')}</strong></p>
              </div>
              <Link to={o.chemin} className={bouton}>{tr('Ouvrir')}</Link>
            </li>
          ))}
          {visibles.filter(o => !o.monMetier).map(carteOutil)}
        </ul>

        {chargement && outils.length === 0 && <p className="text-center text-sm text-gray-500 py-4">{tr('Chargement...')}</p>}
        {!chargement && !erreur && mots.length > 0 && visibles.length + moftalVisibles.length === 0 && (
          <p className="text-center text-sm text-gray-500 py-6">{tr('Aucun outil trouvé.')}</p>
        )}
      </div>

      {choixPass && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center">
            <h3 className="font-black text-lg text-gray-900 mb-1">Pass Info Moftal</h3>
            <p className="text-sm text-gray-500 mb-4">{tr('Choisissez votre abonnement pour partager vos outils.')}</p>
            {(['mois', 'an'] as const).map(p => (
              <button key={p} onClick={() => setPeriode(p)}
                className="w-full rounded-xl border-2 border-blue-300 px-4 py-3 mb-3 text-left hover:bg-blue-50">
                <p className="font-black text-blue-900 text-base">{(prix?.[p] ?? (p === 'mois' ? 5000 : 50000)).toLocaleString('fr-GN')} GNF</p>
                <p className="text-xs text-blue-600">{p === 'mois' ? tr('par mois') : tr('par an')}</p>
              </button>
            ))}
            <button onClick={() => setChoixPass(false)} className="w-full py-2 text-sm text-gray-500">{tr('Fermer')}</button>
          </div>
        </div>
      )}
      {periode && (
        <PaymentModal
          isOpen
          onClose={() => setPeriode(null)}
          onSuccess={() => { setPeriode(null); setChoixPass(false); setAcces(true); }}
          amount={prix?.[periode] ?? (periode === 'mois' ? 5000 : 50000)}
          currency="GNF"
          purpose={periode === 'mois' ? 'publication_outil_mois' : 'publication_outil_an'}
          description={`Pass Info Moftal — par ${periode}`}
        />
      )}
    </div>
  );
}
