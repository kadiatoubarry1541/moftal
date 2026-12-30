import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useI18n } from '../i18n/useI18n'
import { TermsModal } from '../components/TermsModal';
import { hasAcceptedTerms } from '../utils/conditionsUtilisation';
import BoutonRetour from '../components/BoutonRetour'

const API_BASE = import.meta.env.VITE_API_URL || ''

export function LoginMembre() {
  const { tr } = useTraduction()
  const [numeroH, setNumeroH] = useState('')
  const [nomComplet, setNomComplet] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  // Administrateur avec la double authentification : code demandé après le mot de passe
  const [double, setDouble] = useState(false)
  const [codeDouble, setCodeDouble] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useI18n()
  // Page d'où l'on vient (espace patient, application de l'établissement…) :
  // on y revient après la connexion (seulement une adresse de ce site)
  const redirectParam = new URLSearchParams(location.search).get('redirect')
  const retour = (location.state as { from?: string } | null)?.from
    || (redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//') ? redirectParam : null)
    || '/compte'

  // Auto-redirect si déjà connecté 
  useEffect(() => {
    try {
      const session = localStorage.getItem('session_user')
      const token   = localStorage.getItem('token')
      if (session && token) {
        const parsed = JSON.parse(session)
        const user   = parsed.userData || parsed
        if (user?.numeroH) {
          navigate(retour, { replace: true })
          return
        }
      }
    } catch {}
    if (!hasAcceptedTerms()) setShowTerms(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [])

  const onSubmit = async () => {
    setError('')
    setIsLoading(true)

    if (!numeroH || !password) {
      setError(tr("Veuillez remplir le NuméroH, téléphone ou email, et le mot de passe."))
      setIsLoading(false)
      return
    }

    // "numeroH" accepte ici un NuméroH, un téléphone ou un email — la
    // normalisation O→0 ne doit s'appliquer qu'à un vrai NuméroH.
    const raw = numeroH.trim()
    const looksLikeNumeroH = !raw.includes('@') && !/^[0-9\s\-().+]+$/.test(raw)
    const normalizedNumeroH = looksLikeNumeroH ? raw.replace(/O/g, '0').replace(/o/g, '0') : raw

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numeroH: normalizedNumeroH, password, ...(double && codeDouble ? { codeDouble: codeDouble.trim() } : {}) }),
      })
      const data = await res.json()

      if (data.code === 'DOUBLE_AUTH') { setDouble(true); return }
      if (!res.ok || !data.success) {
        if (String(data.code || '').startsWith('DOUBLE_AUTH')) setCodeDouble('')
        setError(trHors(data.message || "Identifiants incorrects. Vérifiez votre NuméroH et mot de passe."))
        return
      }

      // Vérifier que le nom correspond
      const fullName = `${data.user?.prenom || ''} ${data.user?.nomFamille || ''}`.trim().toLowerCase()
      const inputName = nomComplet.trim().toLowerCase()
      if (inputName && fullName && fullName !== inputName) {
        setError(tr("Le nom complet ne correspond pas à ce compte."))
        return
      }

      // Stocker le token et la session
      if (data.token) localStorage.setItem('token', data.token)
      const sessionUser = { ...(data.user || {}), token: data.token }
      localStorage.setItem('session_user', JSON.stringify(sessionUser))

      navigate(retour, { replace: true })
    } catch {
      setError(tr("Erreur lors de la connexion. Vérifiez votre connexion internet."))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
    {showTerms && (
      <TermsModal
        onAccept={() => setShowTerms(false)}
        onDecline={() => navigate('/')}
      />
    )}
    <div className="py-8 px-4">
      <div className="max-w-lg mx-auto w-full space-y-5">
        <BoutonRetour vers="/" />
        <div className="flex justify-center mb-4">
          <img src="/logo-moftal.svg" alt="Moftal" style={{ width: 130, height: 130, display: 'block' }} />
        </div>
        <div className="text-center">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{t('member.login.title')}</h1>
          <p className="text-sm text-gray-600 mt-1">{t('member.login.subtitle')}</p>
        </div>
        
        <div className="card stack">
          <div className="field">
            <label>{t('login.numeroh')}</label>
            <input 
              type="text"
              value={numeroH}
              onChange={(e) => { setNumeroH(e.target.value); setDouble(false); setCodeDouble('') }}
              placeholder={tr("Téléphone, e-mail ou NuméroH")}
              className="w-full"
            />
          </div>
          
          <div className="field">
            <label>{t('member.fullname')}</label>
            <input 
              type="text"
              value={nomComplet}
              onChange={(e) => setNomComplet(e.target.value)}
              placeholder={tr("Ex: Fatoumata Barry")}
              className="w-full"
            />
          </div>
          
          <div className="field">
            <label>{t('login.password')}</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tr("Votre mot de passe")}
                className="pr-10 w-full"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                tabIndex={-1}
                aria-label={showPassword ? tr("Masquer le mot de passe") : tr("Voir le mot de passe")}
              >
                {showPassword ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
          </div>
          
        {double && (
          <div className="field">
            <label htmlFor="code-double">{tr("Code à 6 chiffres ou code de secours")}</label>
            <input id="code-double" autoFocus autoComplete="one-time-code" maxLength={12} value={codeDouble}
              onChange={(e) => setCodeDouble(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSubmit()} className="w-full" />
            <p className="text-xs text-gray-500 mt-1">{tr("Saisissez le code à 6 chiffres de votre application, ou un code de secours.")}</p>
          </div>
        )}
          {error && (
            <div className="error">
              {error}
            </div>
          )}
          
          <div className="actions">
            <button 
              className="btn"
              onClick={onSubmit}
              disabled={isLoading}
            >
              {isLoading ? t('member.loading') : t('member.submit')}
            </button>
          </div>
        </div>
        
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="font-bold text-gray-900 mb-3">{t('member.info.how')}</h3>
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-full bg-emerald-600 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">1</div>
              <div className="flex-1 min-w-0 text-sm text-gray-600">
                <h4 className="font-semibold text-gray-900">{t('member.info.invitation')}</h4>
                <p>{t('member.info.invitation.desc')}</p>
              </div>
            </div>
            
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-full bg-emerald-600 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">2</div>
              <div className="flex-1 min-w-0 text-sm text-gray-600">
                <h4 className="font-semibold text-gray-900">{t('member.info.login')}</h4>
                <p>{t('member.info.login.desc')}</p>
              </div>
            </div>
            
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-full bg-emerald-600 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">3</div>
              <div className="flex-1 min-w-0 text-sm text-gray-600">
                <h4 className="font-semibold text-gray-900">{t('member.info.interaction')}</h4>
                <p>{t('member.info.interaction.desc')}</p>
              </div>
            </div>
          </div>
        </div>
        
        <div className="text-center text-sm text-gray-600">
          <p>{t('member.footer.q')}</p>
          <p>{t('member.footer.a')}</p>
        </div>
      </div>
    </div>
    </>
  )
}
