// Suivi des visites (pages ouvertes, clics, erreurs) : jamais sans l'accord de la
// personne. Le choix est une préférence de cet appareil ; index.html la lit au
// démarrage et ne charge le service de suivi que si la réponse est « oui ».
const CLE = "accordSuivi";
export type AccordSuivi = "oui" | "non" | null;

export function lireAccordSuivi(): AccordSuivi {
  try {
    const v = localStorage.getItem(CLE);
    return v === "oui" || v === "non" ? v : null;
  } catch { return null; }
}

export function choisirAccordSuivi(choix: "oui" | "non") {
  const avant = lireAccordSuivi();
  try { localStorage.setItem(CLE, choix); } catch { /* choix valable pour cette page seulement */ }
  window.dispatchEvent(new Event("accord-suivi"));
  if (choix === "oui") (window as unknown as { chargerSuivi?: () => void }).chargerSuivi?.();
  // Accord retiré : la page est rechargée, le suivi déjà en marche s'arrête aussitôt
  else if (avant === "oui") window.location.reload();
}
