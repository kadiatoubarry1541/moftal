/**
 * Adresse sûre pour l'aperçu d'un fichier choisi ou enregistré sur l'appareil :
 * une adresse locale du navigateur (« blob: ») ou une image prise par la caméra
 * (« data:image/ »). Toute autre valeur est refusée, l'aperçu reste vide.
 */
export function apercuFichier(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith("blob:") || url.startsWith("data:image/") ? encodeURI(url) : undefined;
}

/**
 * Même protection pour un aperçu qui peut aussi montrer une photo déjà
 * enregistrée sur le serveur (« https://… » ou « /uploads/… »).
 */
export function apercuPhoto(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!/^(blob:|data:image\/|https?:\/\/|\/(?!\/))/i.test(url)) return undefined;
  // Les « % » d'une adresse déjà encodée restent tels quels.
  return encodeURI(url).replace(/%25/g, "%");
}
