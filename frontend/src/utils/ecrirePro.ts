// Écrire à un établissement : la messagerie Moftal s'ouvre sur la discussion avec
// lui (son nom, son logo). Gardé en attente si la messagerie n'est pas encore
// affichée (page qui s'ouvre juste après la connexion).
export const EVENEMENT_ECRIRE_PRO = 'ecrire-a-pro'
let enAttente: string | null = null
let lienEnAttente: string | null = null

export function ecrireAuPro(professionalAccountId: string) {
  enAttente = professionalAccountId
  window.dispatchEvent(new Event(EVENEMENT_ECRIRE_PRO))
}

/** Ouvre la discussion avec un confrère (id du lien entre les deux établissements). */
export function ecrireAuConfrere(lienId: string) {
  lienEnAttente = lienId
  window.dispatchEvent(new Event(EVENEMENT_ECRIRE_PRO))
}

export function prendreConfrereEnAttente(): string | null {
  const id = lienEnAttente
  lienEnAttente = null
  return id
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
