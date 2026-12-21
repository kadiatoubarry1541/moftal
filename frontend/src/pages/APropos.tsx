import { Link, useNavigate } from 'react-router-dom'
import { useI18n } from '../i18n/useI18n'

/**
 * Page « À propos » : ouverte par le logo Moftal de l'accueil.
 * C'est le pied de page du site, déplacé tel quel (mêmes textes, mêmes liens, même style).
 */
export default function APropos() {
  const { t } = useI18n()
  const navigate = useNavigate()
  return (
    <div className="min-h-[70vh] bg-white dark:bg-gray-900">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Retour"
          className="w-11 h-11 flex items-center justify-center rounded-full text-2xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          ‹
        </button>
        <img src="/logo-moftal.svg" alt="Moftal" width={40} height={40} style={{ width: 40, height: 40 }} />
      </div>
      <footer className="bg-gray-900 text-white py-2">
        <div className="mx-auto px-6 text-center space-y-0">
        <p className="text-gray-300 text-[9px] leading-tight">
          <span style={{ color: "#22a722" }} className="font-bold inline-flex items-center gap-[3px] align-middle">
            <span style={{ background: "white", borderRadius: 4, padding: 1.5, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              <img src="/logo-moftal.svg" alt="" width={9} height={9} style={{ display: "block", objectFit: "contain" }} />
            </span>
            {t('footer.copy').replace('{year}', String(new Date().getFullYear())).replace('©', '').trim()}
          </span>
          {" · "}{t('footer.tagline')}
          <br />
          {t('footer.system')}
        </p>
        <p className="leading-tight">
          <a href="mailto:support@moftal.com" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
            Contact : support@moftal.com
          </a>
          {" · "}
          <a href="tel:+224625326037" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
            Tél : +224 625 32 60 37
          </a>
        </p>
          <div className="flex justify-center">
            <Link to="/conditions-utilisation" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
              {t('footer.conditions')}
            </Link>
            <span className="text-gray-400 text-[9px]">{" · "}</span>
            <Link to="/politique-confidentialite" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
              {t('footer.privacy')}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
