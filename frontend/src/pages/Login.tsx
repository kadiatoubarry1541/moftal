import { refusMotDePasse } from "../utils/motDePasse";
import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect } from 'react'
import { retourApresConnexion } from "../utils/connexionRetour";
import { useNavigate, Link, useLocation } from 'react-router-dom'
import { api } from '../utils/api'
import { config } from '../config/api'
import { useI18n } from '../i18n/useI18n'
import { TermsModal } from '../components/TermsModal';
import { hasAcceptedTerms } from '../utils/conditionsUtilisation';
import BoutonRetour from '../components/BoutonRetour'

export function Login() {
  const { tr } = useTraduction()
  const [numeroH, setNumeroH] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isNetworkError, setIsNetworkError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [slowServer, setSlowServer] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  // Première connexion d'une personne ajoutée par son téléphone / e-mail
  // (propriétaire, employé, professeur, parent) : elle choisit son mot de passe
  const [premiere, setPremiere] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  // Code à 6 chiffres remis par l'établissement qui a ajouté la personne
  const [codePremiere, setCodePremiere] = useState('')
  // Administrateur avec la double authentification : code demandé après le mot de passe
  const [double, setDouble] = useState(false)
  const [codeDouble, setCodeDouble] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useI18n()
  // Lien d'une application de gestion reçu sans être connecté : retour à cette
  // page après la connexion (seulement une adresse de ce site, jamais un autre)
  const redirectParam = new URLSearchParams(location.search).get('redirect')
  const retour = retourApresConnexion(redirectParam)

  // Auto-redirect si déjà connecté 
  useEffect(() => {
    try {
      const session = localStorage.getItem('session_user')
      const token   = localStorage.getItem('token')
      if (session && token) {
        const parsed = JSON.parse(session)
        const user   = parsed.userData || parsed
        if (user?.numeroH) {
          const from = (location.state as { from?: string } | null)?.from || retour || '/compte'
          navigate(from, { replace: true })
          return
        }
      }
    } catch {}
    if (!hasAcceptedTerms()) setShowTerms(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [])
  const successMessage = (location.state as { message?: string } | null)?.message

  // Auto-remplir depuis sessionStorage si on vient d'un test
  useEffect(() => {
    const testNumeroH = sessionStorage.getItem('test_numeroH')
    const testPassword = sessionStorage.getItem('test_password')
    
    if (testNumeroH && testPassword) {
      setNumeroH(testNumeroH)
      setPassword(testPassword)
      
      // Nettoyer après utilisation
      sessionStorage.removeItem('test_numeroH')
      sessionStorage.removeItem('test_password')
    }
  }, [])

  const allerApresConnexion = () => {
    // Retourner à la page d'origine (espace-pro, gestion, etc.) ou /compte par défaut
    const from = (location.state as { from?: string } | null)?.from || retour || '/compte'
    navigate(from, { replace: true, state: { fromLogin: true } })
  }

  const choisirMotDePasse = async () => {
    const refus = refusMotDePasse(password)
    if (refus) { setError(trHors(refus)); return }
    if (password !== confirmation) { setError(tr("Les mots de passe ne correspondent pas.")); return }
    if (!/^[0-9]{6}$/.test(codePremiere.replace(/\s+/g, ''))) { setError(tr("Saisissez le code de première connexion (6 chiffres) que l'établissement vous a donné.")); return }
    const r = await fetch(`${config.API_BASE_URL}/auth/premiere-connexion`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiant: numeroH.trim(), code: codePremiere.replace(/\s+/g, ''), password }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.success) { setError(trHors(d.message || "Le mot de passe n'a pas été enregistré. Réessayez.")); return }
    localStorage.setItem('token', d.token)
    localStorage.setItem('session_user', JSON.stringify({ numeroH: d.user.numeroH, userData: d.user, token: d.token }))
    window.dispatchEvent(new Event('session-updated'))
    allerApresConnexion()
  }

  // Ce téléphone / e-mail a-t-il été ajouté par un établissement, sans mot de passe encore ?
  const verifierPremiereConnexion = async (): Promise<boolean> => {
    try {
      const r = await fetch(`${config.API_BASE_URL}/auth/premiere-connexion/verifier`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifiant: numeroH.trim() }),
      })
      const d = await r.json().catch(() => ({}))
      return !!d.premiereConnexion
    } catch { return false }
  }

  const onSubmit = async () => {
    if (loading) return
    setError('')
    setIsNetworkError(false)
    setSlowServer(false)
    if (premiere) {
      setLoading(true)
      try { await choisirMotDePasse() } catch { setIsNetworkError(true); setError(tr("Serveur inaccessible. Réessayez dans quelques instants.")) }
      finally { setLoading(false) }
      return
    }
    if (!numeroH) {
      setError(t('login.error_required'))
      return
    }
    if (!password) {
      // Sans mot de passe : peut-être sa toute première connexion
      setLoading(true)
      const p = await verifierPremiereConnexion()
      setLoading(false)
      if (p) { setPremiere(true); return }
      setError(t('login.error_required'))
      return
    }

    try {
      setLoading(true)
      const slowTimer = setTimeout(() => setSlowServer(true), 8000)

      const result = await api.login(numeroH, password, double ? codeDouble.trim() : '')
      clearTimeout(slowTimer)
      setSlowServer(false)

      if (result?.success) {
        allerApresConnexion()
      } else if (result?.code === 'DOUBLE_AUTH') {
        setDouble(true)
      } else if (result?.code?.startsWith('DOUBLE_AUTH')) {
        setCodeDouble('')
        setError(trHors(result.message || ''))
      } else if (result?.networkError) {
        setIsNetworkError(true)
        setError(trHors(result.message || 'Serveur inaccessible. Réessayez dans quelques instants.'))
      } else if (await verifierPremiereConnexion()) {
        // Ajouté(e) par un établissement, jamais connecté(e) : on choisit son mot de passe
        setPremiere(true)
        setConfirmation('')
      } else {
        if (result?.numeroHExists) {
          setError(tr("Mot de passe incorrect."))
        } else if (result?.message) {
          setError(result.message)
        } else {
          setError(tr("Téléphone, e-mail, NuméroH ou mot de passe incorrect."))
        }
      }
    } catch {
      setSlowServer(false)
      setIsNetworkError(true)
      setError(tr("Serveur inaccessible. Réessayez dans quelques instants."))
    } finally {
      setLoading(false)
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
    <div className="stack max-w-lg mx-auto w-full px-4 py-8 sm:py-12">
      <BoutonRetour vers="/" className="self-start" />
      <div className="flex justify-center mb-4">
        <img src="/logo-moftal.svg" alt="Moftal" style={{ width: 130, height: 130, display: 'block' }} />
      </div>
      <h1 className="text-xl xs:text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">{t('login.title')}</h1>
      <div className="card stack">
        <div className="row">
          <div className="col-6">
            <div className="field">
              <label>{t('login.numeroh')}</label>
              <input 
                value={numeroH} 
                onChange={(e)=>{ setNumeroH(e.target.value); setPremiere(false); setDouble(false); setCodeDouble('') }} 
                onKeyPress={(e) => e.key === 'Enter' && onSubmit()}
                placeholder={tr("Téléphone, e-mail ou NuméroH")}
                autoFocus
              />
            </div>
          </div>
          <div className="col-6">
            <div className="field">
              <label>{premiere ? tr("Choisissez votre mot de passe") : t('login.password')}</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e)=>setPassword(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && onSubmit()}
                  className="pr-10 w-full"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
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
          </div>
        </div>
        {premiere && (
          <div className="stack">
            <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 px-3 py-2.5 rounded-lg text-sm">
              <b>{tr("Première connexion.")}</b>{" "}{tr("Vous avez été ajouté(e) par un établissement : saisissez le code à 6 chiffres qu'il vous a donné, puis choisissez votre mot de passe (au moins 8 caractères). Ensuite, vous vous connecterez toujours avec ce téléphone / cet e-mail et ce mot de passe.")}
            </div>
            <div className="field">
              <label>{tr("Code de première connexion")}</label>
              <input inputMode="numeric" maxLength={7} value={codePremiere} placeholder="Ex. : 123456"
                onChange={(e)=>setCodePremiere(e.target.value.replace(/[^0-9 ]/g, ''))} autoComplete="one-time-code" />
              <p className="text-xs text-gray-500 mt-1">{tr("Pas de code ? Demandez-le à l'établissement qui vous a ajouté(e).")}</p>
            </div>
            <div className="field">
              <label>{tr("Confirmez le mot de passe")}</label>
              <input type={showPassword ? 'text' : 'password'} value={confirmation} onChange={(e)=>setConfirmation(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && onSubmit()} autoComplete="new-password" />
            </div>
          </div>
        )}
        {double && (
          <div className="field">
            <label htmlFor="code-double">{tr("Code à 6 chiffres ou code de secours")}</label>
            <input id="code-double" autoFocus autoComplete="one-time-code" maxLength={12} value={codeDouble}
              onChange={(e) => setCodeDouble(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSubmit()} className="w-full" />
            <p className="text-xs text-gray-500 mt-1">{tr("Saisissez le code à 6 chiffres de votre application, ou un code de secours.")}</p>
          </div>
        )}
        {successMessage && (
          <div className="bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200 px-3 py-2 rounded text-sm">
            {successMessage}
          </div>
        )}
        {slowServer && loading && (
          <div className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-3 py-2.5 rounded-lg">
            <svg className="animate-spin h-4 w-4 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
            </svg>
            <span>{tr("Démarrage du serveur en cours, veuillez patienter…")}</span>
          </div>
        )}
        {error && (
          <div className={`rounded-lg px-4 py-3 text-sm flex flex-col gap-3 ${isNetworkError ? 'bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-200' : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'}`}>
            {isNetworkError ? (
              <>
                <div className="flex items-start gap-2">
                  <svg className="h-5 w-5 shrink-0 mt-0.5 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  </svg>
                  <span className="font-medium">{error}</span>
                </div>
                <div className="flex items-center gap-3 pl-7">
                  <button
                    type="button"
                    onClick={() => onSubmit()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-orange-600 hover:bg-orange-700 text-white transition-colors"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    {tr("Réessayer")}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-start gap-2">
                <svg className="h-5 w-5 shrink-0 mt-0.5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>{error}</span>
              </div>
            )}
          </div>
        )}
        <div className="actions">
        <button
          type="button"
          className="btn min-h-[44px] w-full sm:w-auto"
          onClick={onSubmit}
          disabled={loading}
          style={loading ? { opacity: 0.7, cursor: 'wait' } : undefined}
        >
          {loading ? tr("Connexion en cours…") : premiere ? tr("Enregistrer et me connecter") : t('login.submit')}
        </button>
        </div>
        <div className="text-center mt-3">
          <Link to="/mot-de-passe-oublie" className="text-sm text-indigo-500 dark:text-indigo-400 underline hover:no-underline">
            {tr("Mot de passe oublié ?")}
          </Link>
        </div>
        <div className="text-center mt-5 text-gray-600 dark:text-gray-400 text-sm sm:text-base">
          {t('login.signup_prompt')} <Link to="/inscription" className="text-indigo-500 dark:text-indigo-400 underline cursor-pointer hover:no-underline">{t('login.signup_link')}</Link>
        </div>
        <div className="text-center mt-3">
          <Link to="/conditions-utilisation" className="text-xs text-gray-400 hover:text-gray-600 underline">
            {tr("Consulter nos Conditions Générales d'Utilisation")}
          </Link>
          {" · "}
          <Link to="/politique-confidentialite" className="text-xs text-gray-400 hover:text-gray-600 underline">
            {tr("Politique de Confidentialité")}
          </Link>
        </div>
      </div>
    </div>
    </>
  )
}


