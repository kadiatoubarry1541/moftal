/**
 * Adresse sûre pour l'aperçu d'un fichier choisi ou enregistré sur l'appareil :
 * une adresse locale du navigateur (« blob: ») ou une image prise par la caméra
 * (« data:image/ »). Toute autre valeur est refusée, l'aperçu reste vide.
 */
export function apercuFichier(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith("blob:") || url.startsWith("data:image/") ? encodeURI(url) : undefined;
}
