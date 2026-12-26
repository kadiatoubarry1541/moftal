import { enTetesAntiRobot } from './antiRobot'
// En dev : proxy Vite (/api → localhost:7777 via vite.config.ts)
// En prod : VITE_API_URL défini dans .env.production
const API_BASE_URL = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL + '/api'
  : '/api'

export interface AppareilConnecte {
  id: string
  appareil: string
  connecteLe: string
  derniereActivite: string
  actuel: boolean
}

export interface User {
  numeroH: string
  prenom: string
  nomFamille: string
  password: string
  email?: string
  genre?: string
  dateNaissance?: string
  generation?: string
  type?: 'vivant' | 'defunt'
  
  // Activités professionnelles
  activite1?: string
  activite2?: string
  activite3?: string
  
  // Nouveaux champs de lieu de résidence
  lieuResidence1?: string
  lieuResidence2?: string
  lieuResidence3?: string
  
  /** Autres champs du formulaire d'inscription */
  [key: string]: unknown
}

export const api = {
  // Enregistrer un utilisateur vivant (vidéo + photo → payload lourd, timeout long)
  async registerLiving(userData: User) {
    const controller = new AbortController()
    const timeoutMs = 120000 // 2 min — connexion 4G lente tolérée
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const antiRobot = await enTetesAntiRobot()
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...antiRobot,
        },
        body: JSON.stringify({
          ...userData,
          type: 'vivant'
        }),
        signal: controller.signal
      })
      
      if (!response.ok) {
        let errorMessage = `Erreur HTTP: ${response.status}`
        let errors: Array<{ path: string; msg: string }> | undefined
        try {
          const errorData = await response.json()
          if (errorData?.message) errorMessage = errorData.message
          if (Array.isArray(errorData?.errors)) errors = errorData.errors
        } catch {
          // ignore parse error
        }
        return { success: false, user: null, message: errorMessage, errors }
      }
      
      const result = await response.json()
      
      const userSafe = { ...result.user }

      localStorage.setItem('dernier_vivant', JSON.stringify(userSafe))

      if (result.token) {
        localStorage.setItem('token', result.token)
      }

      return { ...result, user: userSafe }
    } catch (error) {
      console.error('Erreur enregistrement vivant:', error)
      const isTimeout = (error as Error)?.name === 'AbortError'
      return {
        success: false,
        user: null,
        message: isTimeout
          ? "L'envoi a pris trop de temps (vidéo ou photo trop lourde). Réessayez ou vérifiez votre connexion."
          : "Le serveur est indisponible ou inaccessible. Vérifiez que le backend tourne sur " + (API_BASE_URL.replace(/\/api\/?$/, '')) + " et réessayez."
      }
    } finally {
      clearTimeout(timeoutId)
    }
  },

  // Enregistrer un utilisateur défunt
  // NuméroH et mot de passe ne sont pas demandés : le serveur génère le NuméroHD
  async registerDeceased(userData: Partial<User> & { nom?: string }) {
    try {
      // Ajouter un défunt exige d'être connecté (le serveur le refuse sinon)
      const jeton = localStorage.getItem('token')
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}),
        },
        body: JSON.stringify({
          ...userData,
          type: 'defunt',
          isDeceased: true,
          // numeroH pas requis pour les défunts — le backend génère DM0001, DM0002…
          prenom: userData.prenom || 'Défunt',
          nomFamille: userData.nom || userData.nomFamille || 'Inconnu',
          // Un défunt n'a pas de compte : ni mot de passe, ni adresse e-mail
          email: undefined,
          password: undefined,
          confirmPassword: undefined
        })
      })

      if (!response.ok) {
        const d = await response.json().catch(() => ({}))
        throw new Error(response.status === 401 ? 'Connectez-vous pour ajouter un défunt.' : (d.message || `Erreur HTTP: ${response.status}`))
      }

      const result = await response.json()

      return { ...result, user: { ...result.user } }
    } catch (error) {
      console.error('Erreur enregistrement défunt:', error)
      return {
        success: false,
        user: null,
        message:
          "Le serveur est indisponible ou trop lent. L'enregistrement du défunt n'a pas été effectué. Veuillez réessayer plus tard."
      }
    }
  },

  // Normalise le NumeroH : espaces et lettre O remplacée par chiffre 0 (évite erreur de saisie)
  normalizeNumeroH(numeroH: string): string {
    return numeroH
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/O/g, '0')
      .replace(/o/g, '0')
  },

  async login(numeroH: string, password: string) {
    // "numeroH" accepte ici un NuméroH, un téléphone ou un email — la
    // normalisation O→0 ne doit s'appliquer qu'à un vrai NuméroH, sinon
    // elle abîmerait un email ou un numéro de téléphone saisi.
    const raw = numeroH.trim()
    const looksLikeNumeroH = !raw.includes('@') && !/^[0-9\s\-().+]+$/.test(raw)
    const normalizedNumeroH = looksLikeNumeroH ? this.normalizeNumeroH(numeroH) : raw
    // En dev : 10s (serveur local, doit répondre immédiatement)
    // En prod : 65s (démarrage à froid Render ~50s)
    const TIMEOUT_MS = import.meta.env.DEV ? 10000 : 65000

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

    const loginUrl = `${API_BASE_URL}/auth/login`
    console.log('[LOGIN] URL:', loginUrl, '| DEV:', import.meta.env.DEV)
    try {
      const response = await fetch(loginUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numeroH: normalizedNumeroH, password }),
        signal: controller.signal
      })
      clearTimeout(timeoutId)

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        return { success: false, message: errorData.message || 'Identifiants incorrects.' }
      }

      const result = await response.json()

      if (result.success) {
        // Stocker seulement les champs essentiels (évite QuotaExceededError sur gros comptes)
        const userSession = {
          numeroH: result.user.numeroH,
          prenom: result.user.prenom,
          nomFamille: result.user.nomFamille,
          genre: result.user.genre,
          generation: result.user.generation,
          type: result.user.type,
          role: result.user.role,
          isActive: result.user.isActive,
          isVerified: result.user.isVerified,
          wallet: result.user.wallet,
          walletCurrency: result.user.walletCurrency,
          statutSocial: result.user.statutSocial,
          lieu1: result.user.lieu1,
          lieu2: result.user.lieu2,
          lieu3: result.user.lieu3,
          lieuResidence1: result.user.lieuResidence1,
          lieuResidence2: result.user.lieuResidence2,
          lieuResidence3: result.user.lieuResidence3,
          prefecture: result.user.prefecture,
          sousPrefecture: result.user.sousPrefecture,
          pays: result.user.pays,
          regionOrigine: result.user.regionOrigine,
          treeVisibility: result.user.treeVisibility,
          photo: result.user.photo,
        }
        // Supprimer uniquement les anciennes données de session (pas les préférences)
        localStorage.removeItem('session_user')
        localStorage.removeItem('dernier_vivant')
        localStorage.removeItem('vivant_video')
        localStorage.removeItem('vivant_written')
        localStorage.setItem('session_user', JSON.stringify({
          numeroH: normalizedNumeroH,
          userData: { ...userSession },
          token: result.token
        }))
        localStorage.setItem('token', result.token ?? '')
        return result
      } else {
        return {
          success: false,
          message: result.message || 'NumeroH ou mot de passe incorrect.',
          numeroHExists: result.numeroHExists
        }
      }
    } catch (error) {
      clearTimeout(timeoutId)
      console.error('[LOGIN] Erreur fetch:', (error as Error)?.name, (error as Error)?.message)
      const isAbort = (error as Error)?.name === 'AbortError'
      return {
        success: false,
        networkError: true,
        message: isAbort
          ? 'Connexion trop lente. Vérifiez votre connexion et réessayez.'
          : 'Le site est momentanément indisponible. Consultez plus tard.'
      }
    }
  },

  // Vérifier si le backend est disponible
  async checkBackendHealth() {
    try {
      const response = await fetch(`${API_BASE_URL}/health`)
      return response.ok
    } catch {
      return false
    }
  },

  // Mot de passe oublié : vérifier identité (NumeroH obligatoire, parent et arbre facultatifs)
  async forgotPasswordVerify(numeroH: string, parentNumeroH?: string, familyCode?: string) {
    const response = await fetch(`${API_BASE_URL}/auth/forgot-password/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await enTetesAntiRobot() },
      body: JSON.stringify({ numeroH, ...(parentNumeroH && { parentNumeroH }), ...(familyCode && { familyCode }) })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, message: data.message || 'Vérification impossible.' }
    }
    return { success: true, otpToken: data.otpToken, emailSent: data.emailSent, maskedEmail: data.maskedEmail }
  },

  // Mot de passe oublié : vérifier le code OTP reçu par email
  async forgotPasswordVerifyCode(otpToken: string, code: string) {
    const response = await fetch(`${API_BASE_URL}/auth/forgot-password/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otpToken, code })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, message: data.message || 'Code incorrect.' }
    }
    return { success: true, token: data.token }
  },

  // Mot de passe oublié : définir le nouveau mot de passe (avec token)
  async forgotPasswordReset(token: string, newPassword: string) {
    const response = await fetch(`${API_BASE_URL}/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, message: data.message || 'Réinitialisation impossible.' }
    }
    return { success: true, message: data.message }
  },

  // Changer son mot de passe depuis son compte (mot de passe actuel requis)
  async changePassword(currentPassword: string, newPassword: string) {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/change-password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ currentPassword, newPassword })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, message: data.message || 'Erreur lors du changement de mot de passe' }
    }
    // Nouvelle session pour cet appareil (les anciennes sont refusées par le serveur)
    if (data.token) {
      localStorage.setItem('token', data.token)
      try {
        const s = JSON.parse(localStorage.getItem('session_user') || 'null')
        if (s) localStorage.setItem('session_user', JSON.stringify({ ...s, token: data.token }))
      } catch { /* session illisible : le jeton suffit */ }
    }
    return { success: true, message: data.message }
  },

  // Appareils connectés à mon compte (téléphones, ordinateurs, application installée)
  async listerAppareils(): Promise<{ success: boolean; message?: string; sessions?: AppareilConnecte[] }> {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/sessions`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return { success: false, message: data.message || 'Impossible de charger vos appareils.' }
    return { success: true, sessions: data.sessions || [] }
  },

  // Déconnecter un appareil à distance
  async deconnecterAppareil(id: string): Promise<{ success: boolean; message?: string }> {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return { success: false, message: data.message || "L'appareil n'a pas pu être déconnecté." }
    return { success: true, message: data.message }
  },

  // Déconnecter tous mes autres appareils (cet appareil reste connecté)
  async deconnecterAutresAppareils(): Promise<{ success: boolean; message?: string; nombre?: number }> {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/sessions/deconnecter-autres`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return { success: false, message: data.message || 'Les autres appareils n\'ont pas pu être déconnectés.' }
    if (data.token) {
      localStorage.setItem('token', data.token)
      try {
        const s = JSON.parse(localStorage.getItem('session_user') || 'null')
        if (s) localStorage.setItem('session_user', JSON.stringify({ ...s, token: data.token }))
      } catch { /* session illisible : le jeton suffit */ }
    }
    return { success: true, message: data.message, nombre: data.nombre }
  },

  // Se déconnecter : la session de cet appareil est fermée sur le serveur
  // (l'envoi continue même si la page change juste après)
  seDeconnecterDuServeur() {
    const token = localStorage.getItem('token')
    if (!token) return
    fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true
    }).catch(() => { /* hors ligne : la session expirera d'elle-même */ })
  },

  // Favoris de la page Services (enregistrés sur le serveur pour la personne)
  // favoris = null : jamais enregistrés sur le serveur
  async lireFavorisServices(): Promise<{ success: boolean; favoris?: string[] | null; message?: string }> {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/me/favoris-services`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return { success: false, message: data.message || 'Favoris indisponibles.' }
    return { success: true, favoris: Array.isArray(data.favoris) ? data.favoris : null }
  },

  async enregistrerFavorisServices(favoris: string[]): Promise<{ success: boolean; message?: string }> {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/me/favoris-services`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ favoris })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return { success: false, message: data.message || "Vos favoris n'ont pas pu être enregistrés." }
    return { success: true }
  },

  // Télécharger toutes ses données (droit d'accès)
  async telechargerMesDonnees() {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/mes-donnees`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.success) return { success: false, message: data.message || "Vos données n'ont pas pu être préparées." }
    const lien = document.createElement('a')
    lien.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    lien.download = `mes-donnees-moftal-${new Date().toISOString().slice(0, 10)}.json`
    lien.click()
    setTimeout(() => URL.revokeObjectURL(lien.href), 60000)
    return { success: true }
  },

  // Supprimer son propre compte (mot de passe requis)
  async deleteAccount(password: string) {
    const token = localStorage.getItem('token')
    const response = await fetch(`${API_BASE_URL}/auth/account`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ password })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, message: data.message || 'Erreur lors de la suppression du compte' }
    }
    return { success: true, message: data.message }
  }
}
