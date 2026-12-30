import { refusMotDePasse } from "../utils/motDePasse";
import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour'
import { useState, useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../utils/api'

export function ForgotPassword() {
  const { tr } = useTraduction()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [step, setStep] = useState<'verify' | 'code' | 'reset'>('verify')
  const [numeroH, setNumeroH] = useState('')
  const [parentNumeroH, setParentNumeroH] = useState('')
  const [familyCode, setFamilyCode] = useState('')
  const [otpToken, setOtpToken] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [token, setToken] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [emailInfo, setEmailInfo] = useState<{ sent: boolean; masked: string | null } | null>(null)

  // Si l'utilisateur clique sur le lien dans son email (?token=...)
  useEffect(() => {
    const urlToken = searchParams.get('token')
    if (urlToken) {
      setToken(urlToken)
      setStep('reset')
    }
  }, [searchParams])

  const onVerify = async () => {
    setError('')
    if (!numeroH.trim()) {
      setError(tr("Veuillez saisir votre NuméroH, votre téléphone ou votre email."))
      return
    }
    setLoading(true)
    try {
      const result = await api.forgotPasswordVerify(
        // Téléphone ou email : envoyés tels quels ; sinon c'est un NuméroH
        /@/.test(numeroH) || /^[\d\s\-().+]+$/.test(numeroH.trim()) ? numeroH.trim() : api.normalizeNumeroH(numeroH),
        parentNumeroH.trim() ? api.normalizeNumeroH(parentNumeroH) : undefined,
        familyCode.trim() ? familyCode.trim().toUpperCase() : undefined
      )
      if (result.success && result.otpToken) {
        setOtpToken(result.otpToken)
        setEmailInfo({
          sent: result.emailSent ?? false,
          masked: result.maskedEmail ?? null,
        })
        setStep('code')
      } else {
        setError(trHors(result.message || 'Vérification échouée.'))
      }
    } catch (e) {
      setError(trHors((e as Error)?.message || 'Erreur de connexion.'))
    } finally {
      setLoading(false)
    }
  }

  const onVerifyCode = async () => {
    setError('')
    if (!otpCode.trim() || otpCode.trim().length !== 6) {
      setError(tr("Veuillez saisir le code à 6 chiffres reçu par email."))
      return
    }
    setLoading(true)
    try {
      const result = await api.forgotPasswordVerifyCode(otpToken, otpCode.trim())
      if (result.success && result.token) {
        setToken(result.token)
        setStep('reset')
      } else {
        setError(trHors(result.message || 'Code incorrect.'))
      }
    } catch (e) {
      setError(trHors((e as Error)?.message || 'Erreur de connexion.'))
    } finally {
      setLoading(false)
    }
  }

  const onReset = async () => {
    setError('')
    const refus = refusMotDePasse(newPassword)
    if (refus) {
      setError(trHors(refus))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(tr("Les deux mots de passe ne correspondent pas."))
      return
    }
    setLoading(true)
    try {
      const result = await api.forgotPasswordReset(token, newPassword)
      if (result.success) {
        navigate('/login', { state: { message: result.message } })
      } else {
        setError(trHors(result.message || 'Réinitialisation échouée.'))
      }
    } catch (e) {
      setError(trHors((e as Error)?.message || 'Erreur de connexion.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="stack max-w-lg mx-auto w-full px-4 py-8 sm:py-12">
      <BoutonRetour vers="/login" className="self-start" />
      <h1 className="text-xl xs:text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">
        {tr("Mot de passe oublié")}
      </h1>
      <div className="card stack">
        {step === 'verify' ? (
          <>
            <p className="text-gray-600 dark:text-gray-400 text-sm">
              {tr("Saisissez votre NuméroH, votre numéro de téléphone ou votre email pour retrouver votre compte.")}
            </p>
            <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {tr("⚠️ Le code est envoyé à l'")}<strong>{tr("email")}</strong>{" "}{tr("du compte : sans email, le compte ne peut pas être récupéré.")}
            </div>

            <div className="field">
              <label>{tr("NuméroH, téléphone ou email")}{" "}<span className="text-red-500">*</span></label>
              <input
                value={numeroH}
                onChange={(e) => setNumeroH(e.target.value)}
                placeholder="Ex : 620 00 00 00 ou G1C1P2R1E1F1 1"
              />
            </div>
            <div className="field">
              <label>{tr("NumeroH d'un parent (père ou mère)")}{" "}<span className="text-gray-400 text-xs font-normal">{tr("— facultatif")}</span></label>
              <input
                value={parentNumeroH}
                onChange={(e) => setParentNumeroH(e.target.value)}
                placeholder="Ex: G1C1P2R1E1F1 0"
              />
            </div>
            <div className="field">
              <label>{tr("Numéro de l'arbre familial")}{" "}<span className="text-gray-400 text-xs font-normal">{tr("— facultatif")}</span></label>
              <input
                value={familyCode}
                onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                placeholder={tr("Ex: FADAMS3")}
              />
              <span className="text-xs text-gray-400">{tr("Visible dans votre arbre généalogique (disponible dès 10 membres)")}</span>
            </div>
            {error && <div className="error">{error}</div>}
            <div className="actions">
              <button
                type="button"
                className="btn min-h-[44px]"
                onClick={onVerify}
                disabled={loading}
              >
                {loading ? tr("Vérification…") : tr("Vérifier mon identité")}
              </button>
            </div>
          </>
        ) : step === 'code' ? (
          <>
            {/* Étape 2 : saisir le code reçu par email */}
            {emailInfo?.sent && emailInfo.masked ? (
              <div className="rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950 dark:border-blue-800 px-4 py-3 text-sm text-blue-800 dark:text-blue-200">
                {tr("Un code à 6 chiffres a été envoyé à")}{" "}<strong>{emailInfo.masked}</strong>{tr(". Saisissez-le ci-dessous.")}
              </div>
            ) : emailInfo?.masked ? (
              <div className="rounded-lg border border-yellow-200 bg-yellow-50 dark:bg-yellow-950 dark:border-yellow-800 px-4 py-3 text-sm text-yellow-800 dark:text-yellow-200">
                {tr("Identité vérifiée, mais l'envoi de l'email à")}{" "}<strong>{emailInfo.masked}</strong>{" "}{tr("a échoué pour le moment. Veuillez réessayer dans quelques minutes.")}
              </div>
            ) : (
              <div className="rounded-lg border border-yellow-200 bg-yellow-50 dark:bg-yellow-950 dark:border-yellow-800 px-4 py-3 text-sm text-yellow-800 dark:text-yellow-200">
                {tr("Identité vérifiée. Aucun email associé à ce compte — veuillez contacter un administrateur.")}
              </div>
            )}
            <div className="field">
              <label>{tr("Code reçu par email")}</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                style={{ letterSpacing: '0.3em', fontSize: '1.5rem', textAlign: 'center' }}
              />
            </div>
            {error && <div className="error">{error}</div>}
            <div className="actions">
              <button
                type="button"
                className="btn min-h-[44px]"
                onClick={onVerifyCode}
                disabled={loading || !emailInfo?.sent}
              >
                {loading ? tr("Vérification…") : tr("Valider le code")}
              </button>
            </div>
            <button
              type="button"
              className="link text-sm text-gray-500 dark:text-gray-400"
              onClick={() => { setStep('verify'); setError(''); setOtpCode(''); setEmailInfo(null) }}
            >
              {tr("← Modifier les informations de vérification")}
            </button>
          </>
        ) : (
          <>
            {/* Étape 3 : nouveau mot de passe */}

            <p className="text-gray-600 dark:text-gray-400 text-sm">
              {tr("Choisissez un nouveau mot de passe (au moins 8 caractères).")}
            </p>
            <div className="field">
              <label>{tr("Nouveau mot de passe")}</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <div className="field">
              <label>{tr("Confirmer le mot de passe")}</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            {error && <div className="error">{error}</div>}
            <div className="actions">
              <button
                type="button"
                className="btn min-h-[44px]"
                onClick={onReset}
                disabled={loading}
              >
                {loading ? tr("Enregistrement…") : tr("Enregistrer le nouveau mot de passe")}
              </button>
            </div>
            {/* Bouton retour seulement si l'utilisateur n'est pas arrivé via un lien email */}
            {!searchParams.get('token') && (
              <button
                type="button"
                className="link text-sm text-gray-500 dark:text-gray-400"
                onClick={() => { setStep('verify'); setError(''); setEmailInfo(null); }}
              >
                {tr("← Modifier les informations de vérification")}
              </button>
            )}
          </>
        )}
        <div className="text-center mt-4 text-gray-600 dark:text-gray-400 text-sm">
          <Link to="/login" className="text-indigo-500 dark:text-indigo-400 underline hover:no-underline">
            {tr("Retour à la connexion")}
          </Link>
        </div>
      </div>
    </div>
  )
}
