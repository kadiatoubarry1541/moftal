import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useEffect, useState } from 'react'
import { getNumeroHForDisplay } from '../utils/auth'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '')

const FEMININ = ['grand-mere', 'tante', 'cousine', 'niece']

interface DemandeFamille {
  id: string
  relation: string
  vousEtes: string
  pourVous: string
  cote?: 'pere' | 'mere' | null
  demandeur: { numeroH: string; prenom?: string; nomFamille?: string; genre?: string } | null
}

// Demandes « je vous ajoute comme mon grand-père / oncle / cousine… » reçues :
// enregistrées en base ; la personne ajoutée confirme ou refuse ici.
export default function DemandesFamilleElargie({ onChange }: { onChange?: () => void }) {
  const { tr } = useTraduction()
  const [demandes, setDemandes] = useState<DemandeFamille[]>([])
  const [envoi, setEnvoi] = useState(false)
  const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` })

  const charger = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/famille-elargie/recues`, { headers: entetes() })
      const data = await res.json()
      if (res.ok && data.success) setDemandes(data.demandes || [])
    } catch { /* la liste reste vide */ }
  }
  useEffect(() => { charger() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const repondre = async (id: string, action: 'confirmer' | 'refuser') => {
    if (action === 'refuser' && !confirm(tr("Refuser cette demande ?"))) return
    setEnvoi(true)
    try {
      const res = await fetch(`${API_BASE}/api/famille-elargie/${id}/${action}`, { method: 'POST', headers: entetes() })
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
    <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-4 mb-4">
      <h3 className="text-sm font-bold text-emerald-800 mb-3">{tr("🌳 Demandes de la famille")}</h3>
      <div className="space-y-3">
        {demandes.map((d) => {
          const nom = d.demandeur ? `${d.demandeur.prenom || ''} ${d.demandeur.nomFamille || ''}`.trim() : 'Une personne'
          return (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-lg p-4 border border-emerald-200">
              <div>
                <p className="font-semibold text-slate-800">{nom}</p>
                <p className="text-sm text-slate-600">
                  {tr("Vous ajoute comme")}{" "}{FEMININ.includes(d.relation) ? 'sa' : tr("son")} <strong>{d.vousEtes}</strong>
                  {d.cote ? ` (${d.cote === 'pere' ? tr("côté de son père") : tr("côté de sa mère")})` : ''}{" "}{tr("— pour vous : votre")}{" "}{d.pourVous}
                </p>
                {d.demandeur && <p className="text-xs text-slate-400">{getNumeroHForDisplay(d.demandeur.numeroH, false)}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => repondre(d.id, 'confirmer')} disabled={envoi}
                  className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-medium rounded-lg">
                  {tr("✓ Confirmer")}
                </button>
                <button onClick={() => repondre(d.id, 'refuser')} disabled={envoi}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium rounded-lg">
                  {tr("Refuser")}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
