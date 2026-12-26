import { useState } from 'react'
import { getPhotoUrl } from '../utils/auth'
import { ecrireA } from '../utils/ecrire'
import { useTraduction } from '../i18n/traduction'

interface Props {
  nom: string
  photo?: string | null
  /** Donné : toucher la photo ouvre la discussion privée avec cette personne */
  numeroH?: string
  taille?: number
}

/** Photo ronde d'une personne (son initiale si elle n'en a pas). */
export default function AvatarPersonne({ nom, photo, numeroH, taille = 40 }: Props) {
  const { tr } = useTraduction()
  const [cassee, setCassee] = useState<string | null>(null)
  const src = getPhotoUrl(photo)
  const rond = (
    <span
      className="rounded-full overflow-hidden bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center flex-shrink-0"
      style={{ width: taille, height: taille, minWidth: taille, fontSize: taille * 0.4 }}
    >
      {src && cassee !== src
        ? <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" onError={() => setCassee(src)} />
        : (nom.trim()[0] || '?').toUpperCase()}
    </span>
  )
  if (!numeroH) return rond
  return (
    <button type="button" onClick={() => ecrireA({ numeroH, nom })} aria-label={tr("Écrire à {nom}", { nom })} title={tr("Écrire à {nom}", { nom })}
      className="rounded-full flex-shrink-0 p-0 bg-transparent active:scale-95 transition-transform">
      {rond}
    </button>
  )
}

/** Nom de l'auteur d'un message de groupe : le toucher ouvre la discussion privée. */
export function NomPersonne({ nom, numeroH, className = '' }: { nom: string; numeroH?: string; className?: string }) {
  const { tr } = useTraduction()
  if (!numeroH) return <span className={className}>{nom}</span>
  return (
    <button type="button" onClick={() => ecrireA({ numeroH, nom })} title={tr("Écrire à {nom}", { nom })}
      className={`text-left break-words underline-offset-2 hover:underline ${className}`}>
      {nom} <span aria-hidden>💬</span>
    </button>
  )
}

/** Bouton « 💬 Écrire » : ouvre la messagerie sur la discussion avec cette personne. */
export function BoutonEcrire({ numeroH, nom, className = '' }: { numeroH?: string | null; nom: string; className?: string }) {
  const { tr } = useTraduction()
  // Fiche d'un enfant sans compte : personne à qui écrire
  if (!numeroH || numeroH.startsWith('ENF-')) return null
  return (
    <button type="button" onClick={() => ecrireA({ numeroH, nom })}
      className={`px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex-shrink-0 ${className}`}>
      {tr("💬 Écrire")}
    </button>
  )
}
