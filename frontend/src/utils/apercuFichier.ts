/**
 * Adresse sûre pour l'aperçu d'un fichier choisi ou enregistré sur l'appareil.
 * Seule une adresse locale du navigateur (« blob: ») est acceptée ; toute autre
 * valeur est refusée, l'aperçu reste vide.
 */
export function apercuFichier(url: string | null | undefined): string | undefined {
  return url && url.startsWith("blob:") ? encodeURI(url) : undefined;
}
