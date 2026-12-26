import { useTraduction } from "../i18n/traduction";
import { Link, Navigate } from 'react-router-dom'
import { useI18n } from '../i18n/useI18n'
import { getSessionUser } from '../utils/auth'

/**
 * Déjà connecté ? On va directement à l'accueil connecté (/compte).
 * Même règle que l'en-tête de l'application (getSessionUser) : avant, l'en-tête
 * affichait le profil connecté mais cette page exigeait en plus la clé « token »,
 * et montrait « Connexion / Créer un compte » sous le profil (application installée
 * qui s'ouvre sur « / »).
 */
function utilisateurConnecte(): boolean {
  const user = getSessionUser()
  if (!user) return false
  // Jeton gardé seulement dans la session : on le remet à sa place habituelle
  try {
    if (!localStorage.getItem('token')) {
      const parsed = JSON.parse(localStorage.getItem('session_user') || '{}')
      if (parsed?.token) localStorage.setItem('token', parsed.token)
    }
  } catch { /* session illisible : getSessionUser l'a déjà validée */ }
  return true
}

export function Home() {
  const { tr } = useTraduction()
  const { t } = useI18n()

  // Redirection immédiate (pas d'effet après affichage) : la page de bienvenue
  // n'apparaît jamais, même un instant, pour un utilisateur connecté.
  if (utilisateurConnecte()) return <Navigate to="/compte" replace />

  return (
    <div className="flex-1 flex flex-col">

      {/* Zone principale : logo + slogan + boutons */}
      <div className="flex-1 flex flex-col items-center justify-center px-6">

        {/* Logo */}
        <img
          src="/logo-moftal.svg"
          alt="Moftal"
          style={{ width: 160, height: 160, display: 'block', margin: '0 auto' }}
        />

        {/* Slogan */}
        <div className="mt-3 mb-6 text-center max-w-[290px] mx-auto text-balance">
          <p className="text-gray-900 font-bold text-base leading-snug">
            {tr("Connaître d'où tu viens. Construire où tu vas.")}
          </p>
          <p className="text-gray-500 font-medium text-xs mt-1 leading-relaxed">
            {tr("Moftal réunit votre famille, vos services et votre communauté — tout en un, partout dans le monde.")}
          </p>
        </div>

        {/* Boutons */}
        <div className="w-full max-w-xs px-6 flex flex-col gap-3">
          <Link
            to="/login"
            className="flex items-center justify-center w-full py-3.5 rounded-xl text-white font-bold text-base tracking-wide shadow-sm transition-all active:scale-[0.98]"
            style={{ backgroundColor: '#22a722' }}
          >
            {t('home.login')}
          </Link>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-gray-200" />
            <span className="text-gray-400 text-xs font-medium">{tr("ou")}</span>
            <div className="flex-1 h-px bg-gray-200" />
          </div>

          <Link
            to="/vivant"
            className="flex items-center justify-center w-full py-3.5 rounded-xl text-white font-bold text-base tracking-wide shadow-sm transition-all active:scale-[0.98]"
            style={{ backgroundColor: '#111111' }}
          >
            {tr("Créer un compte")}
          </Link>

        </div>
      </div>


    </div>
  )
}
