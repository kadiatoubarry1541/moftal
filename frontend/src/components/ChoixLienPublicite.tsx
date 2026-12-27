import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState } from 'react'
import { DESTINATIONS_PUBLICITE, devinerDestination, labelDestination } from '../utils/destinationsPublicite'

const AUTRE = '__autre__'

interface PubTexte {
  titre?: string | null
  description?: string | null
  bouton_texte?: string | null
}

/** Liste des pages de Moftal + « Autre lien » — contrôlée par son parent. */
export function SelectDestination({ value, onChange, pub }: {
  value: string
  onChange: (lien: string) => void
  /** Texte de l'annonce : sert à montrer la page choisie automatiquement */
  pub?: PubTexte
}) {
  const { tr } = useTraduction()
  const connue = !value || DESTINATIONS_PUBLICITE.some(d => d.chemin === value)
  const [autre, setAutre] = useState(!connue)
  const devinee = pub ? devinerDestination(pub) : null

  return (
    <div className="space-y-2">
      <select
        value={autre ? AUTRE : value}
        onChange={e => {
          const v = e.target.value
          if (v === AUTRE) { setAutre(true); return }
          setAutre(false)
          onChange(v)
        }}
        className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
      >
        <option value="">
          {tr("Automatique")}{devinee ? ` — ${labelDestination(devinee)}` : tr(" (selon le texte de l'annonce)")}
        </option>
        {DESTINATIONS_PUBLICITE.map(d => <option key={d.chemin} value={d.chemin}>{tr(d.label)}</option>)}
        <option value={AUTRE}>{tr("Autre lien…")}</option>
      </select>
      {autre && (
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={tr("Ex : /services ou https://...")}
          className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
        />
      )}
    </div>
  )
}

/** Change la page d'une annonce déjà publiée, enregistrée sur le serveur. */
export function ModifierLienPublicite({ pub, enregistrer }: {
  pub: PubTexte & { id: string; lien?: string | null }
  /** Envoie le lien au serveur ; renvoie un message d'erreur ou null si c'est enregistré */
  enregistrer: (id: string, lien: string) => Promise<string | null>
}) {
  const { tr } = useTraduction()
  const initial = pub.lien || ''
  const [lien, setLien] = useState(initial)
  const [enregistre, setEnregistre] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null)

  const sauver = async () => {
    setBusy(true); setMessage(null)
    const erreur = await enregistrer(pub.id, lien.trim())
    setBusy(false)
    if (erreur) { setMessage({ ok: false, texte: erreur }); return }
    setEnregistre(lien.trim())
    setMessage({ ok: true, texte: trHors('Lien enregistré.') })
  }

  return (
    <div className="mt-3 pt-3 border-t border-gray-100">
      {!enregistre && !devinerDestination(pub) && (
        <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5 mb-2">
          {tr("⚠️ Cette annonce n'ouvre encore aucune page quand on appuie dessus. Choisissez sa page ci-dessous puis « Enregistrer le lien ».")}
        </p>
      )}
      <p className="text-xs font-bold text-gray-600 mb-1.5">{tr("🔗 Page ouverte quand on appuie sur l'annonce")}</p>
      <SelectDestination value={lien} onChange={v => { setLien(v); setMessage(null) }} pub={pub} />
      <div className="flex items-center gap-3 mt-2">
        <button
          type="button"
          onClick={sauver}
          disabled={busy || lien.trim() === enregistre}
          className="text-xs bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-lg"
        >
          {busy ? tr("Enregistrement…") : tr("Enregistrer le lien")}
        </button>
        {message && <span className={`text-xs font-semibold ${message.ok ? 'text-green-600' : 'text-red-600'}`}>{message.texte}</span>}
      </div>
    </div>
  )
}

export interface TextesAnnonce {
  titre: string
  description: string
  boutonTexte: string
  lien: string
}

/** Titre, description, bouton et page d'une annonce déjà publiée. */
export function ModifierAnnonce({ pub, enregistrer }: {
  pub: PubTexte & { id: string; lien?: string | null }
  /** Envoie au serveur ; renvoie un message d'erreur ou null si c'est enregistré */
  enregistrer: (id: string, textes: TextesAnnonce) => Promise<string | null>
}) {
  const { tr } = useTraduction()
  const depart: TextesAnnonce = {
    titre: pub.titre || '',
    description: pub.description || '',
    boutonTexte: pub.bouton_texte || '',
    lien: pub.lien || '',
  }
  const [textes, setTextes] = useState(depart)
  const [enregistre, setEnregistre] = useState(depart)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null)
  const change = (k: keyof TextesAnnonce, v: string) => { setTextes(t => ({ ...t, [k]: v })); setMessage(null) }
  const modifie = JSON.stringify(textes) !== JSON.stringify(enregistre)
  const sansPage = !enregistre.lien && !devinerDestination({ titre: enregistre.titre, description: enregistre.description, bouton_texte: enregistre.boutonTexte })

  const sauver = async () => {
    setBusy(true); setMessage(null)
    const erreur = await enregistrer(pub.id, textes)
    setBusy(false)
    if (erreur) { setMessage({ ok: false, texte: erreur }); return }
    setEnregistre(textes)
    setMessage({ ok: true, texte: trHors('Annonce enregistrée.') })
  }

  const champ = 'w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400'
  return (
    <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
      <p className="text-xs font-bold text-gray-600">{tr("✏️ Modifier cette annonce")}</p>
      {sansPage && (
        <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
          {tr("⚠️ Cette annonce n'ouvre encore aucune page quand on appuie dessus. Choisissez sa page ci-dessous.")}
        </p>
      )}
      <input type="text" value={textes.titre} onChange={e => change('titre', e.target.value)} maxLength={120} placeholder={tr("Titre (ex : Créez votre espace pro)")} className={champ} />
      <textarea value={textes.description} onChange={e => change('description', e.target.value)} maxLength={300} rows={2} placeholder={tr("Description (optionnel)")} className={champ + ' resize-none'} />
      <input type="text" value={textes.boutonTexte} onChange={e => change('boutonTexte', e.target.value)} maxLength={40} placeholder={tr("Texte du bouton (ex : Commencer)")} className={champ} />
      <p className="text-xs font-bold text-gray-600 pt-1">{tr("🔗 Page ouverte quand on appuie sur l'annonce")}</p>
      <SelectDestination
        value={textes.lien}
        onChange={v => change('lien', v)}
        pub={{ titre: textes.titre, description: textes.description, bouton_texte: textes.boutonTexte }}
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={sauver}
          disabled={busy || !modifie}
          className="text-xs bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-lg"
        >
          {busy ? tr("Enregistrement…") : tr("Enregistrer")}
        </button>
        {message && <span className={`text-xs font-semibold ${message.ok ? 'text-green-600' : 'text-red-600'}`}>{message.texte}</span>}
      </div>
    </div>
  )
}
