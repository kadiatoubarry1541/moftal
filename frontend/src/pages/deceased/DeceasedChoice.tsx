import { Link } from 'react-router-dom'
import { useI18n } from '../../i18n/useI18n'
import BoutonRetour from '../../components/BoutonRetour'

export function DeceasedChoice() {
  const { t } = useI18n()
  return (
    <div className="stack max-w-lg mx-auto w-full px-4 py-4">
      <BoutonRetour secours="/" className="self-start" />
      <h2>{t('choice.method.title')}</h2>
      <div className="card">
        <div className="simple-options flex flex-col gap-3">
          <Link className="btn" to="/defunt/video">
            {t('choice.method.video')}
          </Link>
          
          <Link className="btn secondary" to="/defunt/formulaire">
            {t('choice.method.written')}
          </Link>
        </div>
      </div>
    </div>
  )
}
