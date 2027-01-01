import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useEffect, useState } from 'react'
import { getNumeroHForDisplay } from '../utils/auth'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '')

interface DemandeFratrie {
  id: string
  sender: { numeroH: string; prenom: string; nomFamille: string; genre?: string } | null
}

// Demandes « je suis ton frère / ta sœur » reçues (bouton « + » de l'arbre) :
// enregistrées en base, à confirmer ou refuser ici — avant, aucun écran ne les montrait.
export default function DemandesFratrie({ onChange }: { onChange?: () => void }) {
  const { tr } = useTraduction()
  const [demandes, setDemandes] = useState<DemandeFratrie[]>([])
  const [envoi, setEnvoi] = useState(false)
  const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` })

  const charger = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/sibling/pending-invitations`, { headers: entetes() })
      const data = await res.json()
      if (res.ok && data.success) setDemandes(data.invitations || [])
    } catch { /* la liste reste vide */ }
  }
  useEffect(() => { charger() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const repondre = async (id: string, action: 'confirm' | 'reject') => {
    if (action === 'reject' && !confirm(tr("Refuser cette demande ?"))) return
    setEnvoi(true)
    try {
      const res = await fetch(`${API_BASE}/api/sibling/${action}/${id}`, { method: 'POST', headers: entetes() })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) alert(trHors(data.message || "La réponse n'a pas été enregistrée."))
      await charger()
      onChange?.()
    } catch {
      alert(tr("Erreur de connexion au serveur"))
    } finally {
      setEnvoi(false)
    }
  }

  if (demandes.length === 0) return null
  return (
    <div className="bg-sky-50 rounded-xl border border-sky-200 p-4 mb-4">
      <h3 className="text-sm font-bold text-sky-800 mb-3">{tr("👫 Demandes frère / sœur")}</h3>
      <div className="space-y-3">
        {demandes.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-3 bg-white rounded-lg p-4 border border-sky-200">
            <div>
              <p className="font-semibold text-slate-800">
                {d.sender ? `${d.sender.prenom} ${d.sender.nomFamille}` : tr("Une personne")}
              </p>
              <p className="text-sm text-slate-500">
                {tr("Dit être votre")}{" "}{d.sender?.genre === 'FEMME' ? tr("sœur") : tr("frère")}
                {d.sender ? ` · ${getNumeroHForDisplay(d.sender.numeroH, false)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => repondre(d.id, 'confirm')} disabled={envoi}
                className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-medium rounded-lg">
                {tr("✓ Confirmer")}
              </button>
              <button onClick={() => repondre(d.id, 'reject')} disabled={envoi}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium rounded-lg">
                {tr("Refuser")}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
