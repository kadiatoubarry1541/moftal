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

/**
 * Adresse d'une photo de profil déjà enregistrée, reconstruite sur une adresse
 * connue : notre serveur (« /api/fichiers/… », « /uploads/… ») ou l'hébergeur
 * des anciennes photos. Toute autre adresse est refusée.
 */
export function photoEnregistree(photo: string | null | undefined): string | undefined {
  if (!photo) return undefined;
  if (photo.startsWith("data:image/")) return encodeURI(photo);
  const serveur = (import.meta.env.VITE_API_URL || "http://localhost:5002").replace(/\/api\/?$/, "");
  const fichier = /\/api\/fichiers\/([\w-]+)/.exec(photo);
  if (fichier) return `${serveur}/api/fichiers/${encodeURIComponent(fichier[1])}`;
  const ancien = /(?:^|\/)uploads\/([^?#]+)/.exec(photo);
  if (ancien) return `${serveur}/uploads/${encodeURI(ancien[1]).replace(/%25/g, "%")}`;
  const enLigne = /^https:\/\/res\.cloudinary\.com\/(.+)$/.exec(photo);
  if (enLigne) return `https://res.cloudinary.com/${encodeURI(enLigne[1]).replace(/%25/g, "%")}`;
  return undefined;
}
