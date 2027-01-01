// Écrire à un établissement : la messagerie Moftal s'ouvre sur la discussion avec
// lui (son nom, son logo). Gardé en attente si la messagerie n'est pas encore
// affichée (page qui s'ouvre juste après la connexion).
export const EVENEMENT_ECRIRE_PRO = 'ecrire-a-pro'
let enAttente: string | null = null

export function ecrireAuPro(professionalAccountId: string) {
  enAttente = professionalAccountId
  window.dispatchEvent(new Event(EVENEMENT_ECRIRE_PRO))
}

/** L'établissement à ouvrir, une seule fois. */
export function prendreProEnAttente(): string | null {
  const id = enAttente
  enAttente = null
  return id
}

/** Page de connexion, qui ramène ensuite à l'établissement (et ouvre la discussion). */
export const connexionPourPro = (id: string, ecrire = false) =>
  `/login?redirect=${encodeURIComponent(`/rendez-vous/${id}${ecrire ? '?ecrire=1' : ''}`)}`
