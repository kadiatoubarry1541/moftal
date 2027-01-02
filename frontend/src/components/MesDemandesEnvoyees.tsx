import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useEffect, useState } from 'react'
import { getNumeroHForDisplay } from '../utils/auth'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '')

interface Personne { numeroH: string; prenom?: string; nomFamille?: string; genre?: string }
interface Ligne { cle: string; titre: string; personne: Personne | null; annuler: () => Promise<Response> }

const LIBELLES: Record<string, string> = {
  'grand-pere': 'grand-père', 'grand-mere': 'grand-mère', oncle: 'oncle', tante: 'tante', cousin: 'cousin',
  cousine: 'cousine', neveu: 'neveu', niece: 'nièce', 'petit-fils': 'petit-fils', 'petite-fille': 'petite-fille'
}
const cote = (c?: string | null) => (c === 'pere' ? ` (${trHors('côté père')})` : c === 'mere' ? ` (${trHors('côté mère')})` : '')
const nom = (p: Personne | null) => (p ? `${p.prenom || ''} ${p.nomFamille || ''}`.trim() || getNumeroHForDisplay(p.numeroH, false) : 'Une personne')

// Ce que j'ai envoyé et qui attend une réponse (père / mère, frère / sœur, famille
// élargie), et ma famille élargie confirmée — tout vient de la base ; on peut
// annuler une demande ou retirer un lien (rien n'est effacé : le lien est désactivé).
export default function MesDemandesEnvoyees() {
  const { tr } = useTraduction()
  const [envoyees, setEnvoyees] = useState<Ligne[]>([])
  const [liens, setLiens] = useState<Ligne[]>([])
  const [erreur, setErreur] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` })
  const lire = async (url: string) => {
    const r = await fetch(`${API_BASE}${url}`, { headers: entetes() })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.success) throw new Error(trHors(d.message || 'Erreur'))
    return d
  }

  const charger = async () => {
    try {
      const [parents, fratrie, elargie, mesLiens] = await Promise.all([
        lire('/api/family-tree/mes-demandes-envoyees'),
        lire('/api/sibling/pending-sent'),
        lire('/api/famille-elargie/envoyees'),
        lire('/api/famille-elargie/mes-liens'),
      ])
      const post = (url: string) => () => fetch(`${API_BASE}${url}`, { method: 'POST', headers: entetes() })
      const del = (url: string) => () => fetch(`${API_BASE}${url}`, { method: 'DELETE', headers: entetes() })
      setEnvoyees([
        ...(parents.demandes || []).map((d: { id: string; parentType: string; parent: Personne | null }) => ({
          cle: `p-${d.id}`, titre: d.parentType === 'mere' ? trHors('Votre mère') : trHors('Votre père'), personne: d.parent,
          annuler: post(`/api/family-tree/mes-demandes-envoyees/${d.id}/annuler`) })),
        ...(fratrie.invitations || []).map((d: { id: string; target: Personne | null }) => ({
          cle: `s-${d.id}`, titre: d.target?.genre === 'FEMME' ? trHors('Votre sœur') : trHors('Votre frère'), personne: d.target,
          annuler: del(`/api/sibling/link/${d.id}`) })),
        ...(elargie.demandes || []).map((d: { id: string; relation: string; cote?: string | null; personne: Personne | null }) => ({
          cle: `e-${d.id}`, titre: trHors("Votre {a}{b}", { a: trHors(LIBELLES[d.relation] || d.relation), b: cote(d.cote) }), personne: d.personne,
          annuler: del(`/api/famille-elargie/${d.id}`) })),
      ])
      setLiens((mesLiens.liens || []).map((l: { id: string; relation: string; cote?: string | null; personne: Personne | null }) => ({
        cle: `l-${l.id}`, titre: trHors("Votre {a}{b}", { a: trHors(LIBELLES[l.relation] || l.relation), b: cote(l.cote) }), personne: l.personne,
        annuler: del(`/api/famille-elargie/${l.id}`) })))
      setErreur('')
    } catch {
      setErreur(tr("Impossible de charger vos demandes. Vérifiez votre connexion."))
    }
  }
  useEffect(() => { charger() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const agir = async (l: Ligne, question: string) => {
    if (!confirm(question)) return
    setEnvoi(true)
    try {
      const r = await l.annuler()
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) alert(trHors(d.message || "L'action n'a pas été enregistrée."))
      await charger()
    } catch {
      alert(tr("Erreur de connexion au serveur"))
    } finally {
      setEnvoi(false)
    }
  }

  if (erreur) return <p className="text-sm text-red-600 mb-4">{trHors(erreur)}</p>
  if (envoyees.length === 0 && liens.length === 0) return null
  const liste = (lignes: Ligne[], bouton: string, question: (l: Ligne) => string) => (
    <div className="space-y-2">
      {lignes.map((l) => (
        <div key={l.cle} className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-lg p-3 border border-slate-200">
          <div>
            <p className="font-semibold text-slate-800">{nom(l.personne)}</p>
            <p className="text-sm text-slate-500">{l.titre}</p>
          </div>
          <button onClick={() => agir(l, question(l))} disabled={envoi}
            className="px-3 py-1.5 text-sm bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-medium rounded-lg border border-slate-300">
            {bouton}
          </button>
        </div>
      ))}
    </div>
  )
  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 mb-4 space-y-4">
      {envoyees.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-slate-700 mb-2">{tr("⏳ Mes demandes en attente de réponse")}</h3>
          {liste(envoyees, 'Annuler', (l) => trHors("Annuler la demande envoyée à {a} ?", { a: nom(l.personne) }))}
        </div>
      )}
      {liens.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-slate-700 mb-2">{tr("🌳 Ma famille élargie confirmée")}</h3>
          {liste(liens, 'Retirer', (l) => trHors("Retirer {a} de votre famille élargie ?", { a: nom(l.personne) }))}
        </div>
      )}
    </div>
  )
}
