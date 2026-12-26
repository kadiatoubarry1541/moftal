// Écrire à quelqu'un depuis n'importe quelle page : la messagerie s'ouvre
// directement sur la discussion avec cette personne (famille, voisin, ami).
export const EVENEMENT_ECRIRE = 'ecrire-a'
export interface PersonneAEcrire { numeroH: string; nom: string }

export function ecrireA(personne: PersonneAEcrire) {
  window.dispatchEvent(new CustomEvent<PersonneAEcrire>(EVENEMENT_ECRIRE, { detail: personne }))
}

/** Texte qui accompagne une photo ou une vidéo (jamais le simple mot « 📷 Photo »). */
export function legendeMedia(msg: { messageType?: string; type?: string; content?: string }): string {
  const type = msg.messageType || msg.type
  if (!type || type === 'text' || !msg.content) return ''
  return /^(📷 Photo|🎬 Vidéo|🎥 Vidéo|🎤 Message vocal)$/u.test(msg.content.trim()) ? '' : msg.content
}
