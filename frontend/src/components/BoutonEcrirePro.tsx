import { useNavigate } from 'react-router-dom'
import { IconeMessage } from './IconeMessage'
import { useTraduction } from '../i18n/traduction'
import { connexionPourPro, ecrireAuPro } from '../utils/ecrirePro'

/** « Écrire » à un établissement, dans la messagerie Moftal. Visiteur : connexion, puis la discussion s'ouvre. */
export default function BoutonEcrirePro({ id, nom, icone = false, className = '' }: {
  id: string
  nom: string
  /** Le logo de la messagerie seul, sans texte */
  icone?: boolean
  className?: string
}) {
  const { tr } = useTraduction()
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => (localStorage.getItem('token') ? ecrireAuPro(id) : navigate(connexionPourPro(id, true)))}
      aria-label={tr("Écrire à {nom}", { nom })}
      title={tr("Écrire à {nom}", { nom })}
      className={`flex items-center justify-center gap-1.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl transition-colors ${className}`}
    >
      <IconeMessage taille={22} />{!icone && tr("Écrire")}
    </button>
  )
}
