import { trHors } from "../i18n/traduction";
import { useEffect, useMemo, useState } from 'react'
import AvatarPersonne from './AvatarPersonne'
import LienBadge from './LienBadge'
import { useTraduction } from '../i18n/traduction'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

interface Groupe { id: string; titre: string }
interface Personne { numeroH: string; prenom?: string; nomFamille?: string; photo?: string | null; lien?: string | null; relation?: string | null }
interface Destinations {
  familles: { conjoint: string | null; titre: string }[]
  quartiers: Groupe[]
  activites: Groupe[]
  personnes: Personne[]
}

const RAYONS = [
  { titre: '🏠 Ma famille', liens: ['famille'] },
  { titre: '🏘️ Mes voisins', liens: ['voisin'] },
  { titre: '👥 Mes amis', liens: ['connaissance', 'precieux', 'activite'] },
]
const MAX_PAR_RAYON = 40
const sansAccent = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * Envoyer une information d'Info Moftal : la personne coche librement ses groupes
 * (famille, quartier, activité) et ses proches ; tout part dans la messagerie Moftal.
 */
export default function PartagerInfo({ type, card, texte, onFermer }: { type: string; card: object; texte: string; onFermer: () => void }) {
  const { tr } = useTraduction()
  const [dest, setDest] = useState<Destinations | null>(null)
  const [erreur, setErreur] = useState('')
  const [choix, setChoix] = useState<Set<string>>(new Set())
  const [recherche, setRecherche] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const [resultat, setResultat] = useState<{ envoyes: number; echecs: string[] } | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) { setErreur(trHors('Connectez-vous pour envoyer.')); return }
    fetch(`${API_BASE}/api/partages/destinations`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setDest(d); else setErreur(trHors(d.message || 'Erreur serveur')) })
      .catch(() => setErreur(trHors('Erreur réseau. Vérifiez votre connexion et réessayez.')))
  }, [])

  const basculer = (cle: string) => setChoix(prev => {
    const suite = new Set(prev)
    if (!suite.delete(cle)) suite.add(cle)
    return suite
  })

  const groupes = useMemo(() => dest ? [
    ...dest.familles.map(f => ({ cle: `f:${f.conjoint || ''}`, icone: '👨‍👩‍👧‍👦', titre: f.conjoint ? tr('Famille de {nom}', { nom: f.titre.replace(/^Famille de /, '') }) : tr(f.titre), aide: 'Toute la famille le voit' })),
    ...dest.quartiers.map(q => ({ cle: `q:${q.id}`, icone: '🏘️', titre: q.titre, aide: 'Tout le quartier le voit' })),
    ...dest.activites.map(a => ({ cle: `a:${a.id}`, icone: '💼', titre: tr(a.titre), aide: 'Tout le groupe de l’activité le voit' })),
  ] : [], [dest, tr])

  const envoyer = async () => {
    if (!choix.size || envoi) return
    setEnvoi(true); setErreur('')
    const de = (lettre: string) => [...choix].filter(c => c.startsWith(`${lettre}:`)).map(c => c.slice(2))
    try {
      const res = await fetch(`${API_BASE}/api/partages/info`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, card, texte, destinations: { familles: de('f'), quartiers: de('q'), activites: de('a'), personnes: de('p') } }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok && d.success) setResultat({ envoyes: d.envoyes, echecs: d.echecs || [] })
      else setErreur(trHors(d.message || "L'information n'a pas été envoyée. Réessayez."))
    } catch {
      setErreur(trHors('Erreur réseau. Vérifiez votre connexion et réessayez.'))
    } finally {
      setEnvoi(false)
    }
  }

  const cherche = sansAccent(recherche.trim())
  const ligne = (cle: string, contenu: React.ReactNode) => (
    <label key={cle} className={`flex items-center gap-3 rounded-xl border p-2.5 cursor-pointer ${choix.has(cle) ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 bg-white'}`}>
      {contenu}
      <input type="checkbox" checked={choix.has(cle)} onChange={() => basculer(cle)} className="w-5 h-5 flex-shrink-0 accent-emerald-600" />
    </label>
  )

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onFermer}>
      <div role="dialog" aria-modal="true" aria-label={tr("Envoyer l'information")} onClick={e => e.stopPropagation()}
        className="bg-white text-gray-900 rounded-t-2xl sm:rounded-2xl w-full sm:max-w-md max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold">{tr("Envoyer l'information")}</h3>
            <p className="text-xs text-gray-500">{tr("Vous choisissez librement qui la reçoit.")}</p>
          </div>
          <button onClick={onFermer} aria-label={tr("Fermer")} className="w-11 h-11 flex-shrink-0 rounded-lg hover:bg-gray-100">✕</button>
        </div>

        {resultat ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-4xl" aria-hidden>✅</p>
            <p className="font-semibold" role="status">{tr("Information envoyée ({n}).", { n: resultat.envoyes })}</p>
            {resultat.echecs.length > 0 && <p className="text-sm text-red-600 break-words">{tr("Non envoyée à : {noms}", { noms: resultat.echecs.join(', ') })}</p>}
            <p className="text-sm text-gray-500">{tr("Vous la retrouvez dans la messagerie.")}</p>
            <button onClick={onFermer} className="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold">{tr("Fermer")}</button>
          </div>
        ) : (
          <>
            <div className="overflow-y-auto flex-1 min-h-0 p-4 space-y-4">
              {!dest && !erreur && <p className="text-center text-sm text-gray-500 py-8">{tr("Chargement...")}</p>}
              {dest && (
                <>
                  <section className="space-y-2">
                    <h4 className="text-sm font-bold text-gray-700">{tr("📢 À un groupe")}</h4>
                    {groupes.map(g => ligne(g.cle, <>
                      <span className="text-2xl flex-shrink-0" aria-hidden>{g.icone}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold break-words">{g.titre}</span>
                        <span className="block text-xs text-gray-500">{tr(g.aide)}</span>
                      </span>
                    </>))}
                  </section>
                  <section className="space-y-2">
                    <h4 className="text-sm font-bold text-gray-700">{tr("✉️ À une personne")}</h4>
                    {dest.personnes.length === 0
                      ? <p className="text-sm text-gray-500">{tr("Aucune personne liée à vous pour le moment.")}</p>
                      : <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)} placeholder={tr("Chercher un nom, une tante, un voisin…")} aria-label={tr("Chercher une personne")}
                          className="w-full min-w-0 px-3 py-2.5 rounded-full border border-gray-300 text-sm" />}
                    {RAYONS.map(r => {
                      const trouves = dest.personnes.filter(p => r.liens.includes(p.lien || '')
                        && (!cherche || sansAccent(`${p.prenom || ''} ${p.nomFamille || ''} ${p.relation ? `${p.relation} ${tr(p.relation)}` : ''}`).includes(cherche)))
                      if (!trouves.length) return null
                      return (
                        <div key={r.titre} className="space-y-2">
                          <p className="text-xs font-semibold text-gray-500 pt-1">{tr(r.titre)} ({trouves.length})</p>
                          {trouves.slice(0, MAX_PAR_RAYON).map(p => ligne(`p:${p.numeroH}`, <>
                            <AvatarPersonne nom={p.prenom || ''} photo={p.photo} />
                            <span className="flex-1 min-w-0">
                              <span className="block text-sm font-semibold break-words">{p.prenom} {p.nomFamille}</span>
                              <LienBadge lien={p.lien} relation={p.relation} />
                            </span>
                          </>))}
                          {trouves.length > MAX_PAR_RAYON && <p className="text-xs text-gray-500 text-center">{tr("Cherchez un nom pour voir les autres.")}</p>}
                        </div>
                      )
                    })}
                  </section>
                </>
              )}
            </div>
            <div className="border-t p-3 flex-shrink-0 space-y-2" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}>
              {erreur && <p role="alert" className="text-sm text-red-600 text-center">{tr(erreur)}</p>}
              <button onClick={envoyer} disabled={!choix.size || envoi}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white font-bold">
                {envoi ? tr("Envoi en cours…") : choix.size ? tr("Envoyer ({n})", { n: choix.size }) : tr("Choisissez à qui envoyer")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
