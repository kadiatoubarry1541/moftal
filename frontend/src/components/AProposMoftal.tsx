import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/useI18n'

/** Événement qui ouvre le Guide IA (monté une seule fois dans App) */
export const OUVRIR_GUIDE_IA = 'moftal:ouvrir-guide-ia'

/**
 * « À propos de Moftal » : ce que montrait le pied de page (contact, conditions,
 * confidentialité, Guide IA). S'ouvre en touchant le logo Moftal de l'accueil.
 */
export function AProposMoftal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()

  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', surTouche)
    return () => document.removeEventListener('keydown', surTouche)
  }, [onClose])

  const ligne = 'flex items-center gap-3 w-full min-h-[48px] px-4 rounded-xl bg-gray-50 hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 text-sm font-semibold text-gray-800 dark:text-gray-100 text-left transition-colors'

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="apropos-titre"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-white dark:bg-gray-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col gap-3"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="flex flex-col items-center gap-1 text-center">
          <img src="/logo-moftal.svg" alt="" width={64} height={64} className="w-16 h-16" />
          <h2 id="apropos-titre" className="text-lg font-extrabold text-gray-900 dark:text-white">
            {t('footer.copy').replace('{year}', String(new Date().getFullYear())).replace('©', '').trim()}
          </h2>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            {t('footer.tagline')} · {t('footer.system')}
          </p>
        </div>

        <a href="mailto:support@moftal.com" className={ligne}><span aria-hidden="true">✉️</span>Contact : support@moftal.com</a>
        <a href="tel:+224625326037" className={ligne}><span aria-hidden="true">📞</span>Tél : +224 625 32 60 37</a>
        <Link to="/conditions-utilisation" onClick={onClose} className={ligne}><span aria-hidden="true">📄</span>{t('footer.conditions')}</Link>
        <Link to="/politique-confidentialite" onClick={onClose} className={ligne}><span aria-hidden="true">🔒</span>{t('footer.privacy')}</Link>
        <button
          type="button"
          onClick={() => { onClose(); window.dispatchEvent(new Event(OUVRIR_GUIDE_IA)) }}
          className={ligne}
        >
          <span aria-hidden="true">❓</span>Guide IA
        </button>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-sm font-bold transition-colors dark:bg-gray-700"
        >
          Fermer
        </button>
      </div>
    </div>
  )
}
