export interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  role?: string;
  isAdmin?: boolean;
  /** Nom seul (anciens comptes) */
  nom?: string;
  genre?: "HOMME" | "FEMME" | "AUTRE" | string;
  photo?: string | null;
  /** Photos de couple et de famille (Mes Amours, Noyau) */
  manPhoto?: string | null;
  familyPhoto?: string | null;
  prenomPere?: string;
  numeroHPere?: string;
  prenomMere?: string;
  numeroHMere?: string;
  conjointPrenom?: string;
  conjointNumeroH?: string;
  conjointNomFamille?: string;
  conjointGenre?: string;
  conjointPhoto?: string;
  /** Lieu de vie (Terre ADAM, quartier) */
  quartier?: string;
  ville?: string;
  pays?: string;
  specialite?: string;
  /** Téléphone (selon l'ancienneté du compte) */
  tel1?: string;
  telephone?: string;
  phone?: string;
  email?: string;
  /** NuméroH au format serveur (snake_case) */
  numero_h?: string;
  /** Autres champs du profil, lus après vérification */
  [key: string]: unknown;
}

/**
 * Jeton de connexion. Il est rangé à part ; d'anciennes sessions ne l'ont que
 * dans « session_user » — et certaines sessions ne l'ont pas là du tout.
 */
export function jetonSession(): string | null {
  try {
    return localStorage.getItem("token") || JSON.parse(localStorage.getItem("session_user") || "null")?.token || null;
  } catch { return null; }
}

/**
 * Vérifie si l'utilisateur est connecté et retourne ses données
 * @returns UserData si connecté, null sinon
 */
export function getSessionUser(): UserData | null {
  try {
    const session = localStorage.getItem("session_user");
    if (!session) {
      // Si pas de session, vérifier si un token existe (utilisateur peut être connecté)
      const token = localStorage.getItem("token");
      if (token) {
        console.warn("Token trouvé mais session manquante - l'utilisateur peut être connecté");
        // Ne pas retourner null immédiatement, essayer de récupérer les données
      }
      return null;
    }

    // Essayer de parser la session
    let parsed;
    try {
      parsed = JSON.parse(session);
    } catch (parseError) {
      console.error('Erreur lors du parsing de la session:', parseError);
      // Si le parsing échoue, vérifier si un token existe
      const token = localStorage.getItem("token");
      if (token) {
        console.warn("Session invalide mais token trouvé - l'utilisateur peut être connecté");
      }
      return null;
    }

    const user = parsed.userData || parsed;
    
    if (!user || !user.numeroH) {
      // Si pas de données utilisateur valides, vérifier si un token existe
      const token = localStorage.getItem("token");
      if (token) {
        console.warn("Session incomplète mais token trouvé - l'utilisateur peut être connecté");
      }
      return null;
    }
    
    return user as UserData;
  } catch (error) {
    console.error('Erreur lors de la lecture de la session:', error);
    // En cas d'erreur, vérifier si un token existe
    const token = localStorage.getItem("token");
    if (token) {
      console.warn("Erreur de session mais token trouvé - l'utilisateur peut être connecté");
    }
    return null;
  }
}

/**
 * Vérifie si l'utilisateur est un administrateur
 * @param user - Les données de l'utilisateur
 * @returns true si admin, false sinon
 */
// Ancien compte administrateur (G0…), redevenu simple utilisateur : jamais admin,
// même si un ancien rôle « admin » est encore enregistré sur le téléphone.
export const ANCIENS_ADMINS = ["G0C0P0R0E0F0 0"];
export const estAncienAdmin = (numeroH?: string | null) => ANCIENS_ADMINS.includes(String(numeroH || "").trim().replace(/\s+/g, " "));

export function isAdmin(user: Partial<Pick<UserData, "role" | "isAdmin" | "numeroH">> | null): boolean {
  if (!user) return false;
  if (estAncienAdmin(user.numeroH)) return false;
  
  const role = user.role?.toLowerCase() || '';
  return (
    role === 'admin' ||
    role === 'super-admin' ||
    role === 'administrator' ||
    user.isAdmin === true ||
    user.numeroH === 'G7C7P7R7E7F7 7'
  );
}

/**
 * Vérifie si l'utilisateur est l'administrateur principal (seul à voir le badge couronne / droits roi)
 * @param user - Les données de l'utilisateur
 * @returns true si admin principal, false sinon
 */
export function isMasterAdmin(user: UserData | null): boolean {
  if (!user || estAncienAdmin(user.numeroH)) return false;
  const role = user.role?.toLowerCase() || '';
  return (
    user.numeroH === 'G7C7P7R7E7F7 7' ||
    role === 'super-admin'
  );
}

/** Super Admin Principal (G7) : accès complet + peut accorder la visibilité */
export function isSuperAdmin7(user: UserData | null): boolean {
  if (!user) return false;
  return user.numeroH === 'G7C7P7R7E7F7 7';
}

/** L'ancien « petit admin » (G0) est redevenu un simple utilisateur */
export function isSubAdmin0(_user: UserData | null): boolean {
  return false;
}

/**
 * Vérifie si l'utilisateur est connecté
 * @returns true si connecté, false sinon
 */
export function isAuthenticated(): boolean {
  return getSessionUser() !== null;
}

/**
 * Vérifie si l'utilisateur est connecté et est admin
 * @returns true si connecté et admin, false sinon
 */
export function isAdminAuthenticated(): boolean {
  const user = getSessionUser();
  return user !== null && isAdmin(user);
}

/**
 * Construit l'URL complète de la photo de profil utilisateur.
 * Gère les cas : data URI, URL absolue HTTP, chemin relatif serveur, et absence de photo.
 * @param photo - Le champ photo de l'utilisateur (peut être undefined/null)
 * @returns L'URL complète ou null si pas de photo
 */
export function getPhotoUrl(photo?: string | null): string | null {
  if (!photo) return null;
  // Data URI (photo capturée localement)
  if (photo.startsWith("data:")) return photo;
  // Blob URL (preview locale)
  if (photo.startsWith("blob:")) return photo;
  // URL absolue (déjà complète)
  if (photo.startsWith("http://") || photo.startsWith("https://")) return photo;
  // Chemin relatif du serveur (ex: /uploads/photo-123.jpg)
  // On préfixe toujours avec l'URL du backend pour que ça marche en prod
  const _backendBase = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');
  if (photo.startsWith("/uploads/")) return `${_backendBase}${photo}`;
  if (photo.startsWith("uploads/")) return `${_backendBase}/${photo}`;
  // Autre chemin relatif - construire l'URL complète
  const baseUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');
  return `${baseUrl}${photo.startsWith("/") ? photo : "/" + photo}`;
}

/**
 * RÈGLE : Le compteur du NumeroH (chiffre après l'espace) est confidentiel.
 * Il ne doit apparaître que sur la page Identité de l'utilisateur (sécurité).
 * Partout ailleurs (tableau de bord, profil, modale, etc.) on n'affiche que la partie avant l'espace.
 * Pour les autres utilisateurs, on n'affiche jamais le compteur.
 * @param showCompteur - true uniquement sur la page Identité (/identite), false partout ailleurs
 */
export function getNumeroHForDisplay(
  numeroH: string | null | undefined,
  isOwner: boolean,
  showCompteur: boolean = false
): string {
  if (!numeroH || typeof numeroH !== "string") return "";
  const trimmed = numeroH.trim();
  if (!trimmed) return "";
  // Compte créé par inscription rapide : le vrai NuméroH arrive avec la mise à jour du profil
  if (trimmed.startsWith("TMP-")) return "Profil à mettre à jour";
  const parts = trimmed.split(/\s+/);
  const sansCompteur = parts[0] ?? trimmed;
  if (showCompteur && isOwner) return trimmed;
  return sansCompteur;
}

