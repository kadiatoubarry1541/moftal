// Brouillon du panier d'un site, pour cet onglet seulement : il n'est pas perdu
// quand le client doit se connecter avant de payer.
const cle = (tenantCode?: string) => `panier_site_${tenantCode || ""}`;

export function lirePanier<T>(tenantCode: string | undefined, vide: T): T {
  try { return (JSON.parse(sessionStorage.getItem(cle(tenantCode)) || "null") as T | null) ?? vide; } catch { return vide; }
}

export function ecrirePanier(tenantCode: string | undefined, panier: unknown) {
  try { sessionStorage.setItem(cle(tenantCode), JSON.stringify(panier)); } catch { /* stockage indisponible : panier non gardé */ }
}
