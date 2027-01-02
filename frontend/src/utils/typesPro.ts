// Nom en français et icône de chaque secteur professionnel : une seule liste
// pour tous les écrans (un secteur oublié s'affichait en anglais : « beauty »).
export const TYPE_LABELS: Record<string, { label: string; icon: string }> = {
  clinic:          { label: "Clinique / Hôpital",         icon: "🏥" },
  health_worker:   { label: "Médecin / Agent de santé",   icon: "👨‍⚕️" },
  security_agency: { label: "Agence de sécurité",         icon: "🛡️" },
  journalist:      { label: "Journaliste / Média",        icon: "📰" },
  enterprise:      { label: "Entreprise",                 icon: "🏢" },
  school:          { label: "École / Professeur",         icon: "🎓" },
  supplier:        { label: "Fournisseur / Grossiste",    icon: "📦" },
  vendor:          { label: "Vendeur",                    icon: "🛒" },
  producer:        { label: "Entreprise de production",   icon: "🏭" },
  broker:          { label: "Démarcheur / Location",      icon: "🏘️" },
  scientist:       { label: "Chercheur / Scientifique",   icon: "🔬" },
  ngo:             { label: "ONG / Association",          icon: "🤝" },
  restaurant:      { label: "Restaurant",                 icon: "🍽️" },
  transport:       { label: "Transport & Livraison",      icon: "🚗" },
  beauty:          { label: "Beauté & Bien-être",         icon: "💈" },
  artisan:         { label: "Artisanat & Services",       icon: "🔧" },
  lawyer:          { label: "Avocat / Cabinet d'avocats", icon: "⚖️" },
  legal_advisor:   { label: "Conseil juridique",          icon: "📜" },
  mosque:          { label: "Mosquée",                    icon: "🕌" },
  madrasa:         { label: "Madrasa",                    icon: "📖" },
  commerce:        { label: "Commerce",                   icon: "🏪" },
  mairie:          { label: "Mairie",                     icon: "🏛️" },
  immobilier:      { label: "Immobilier",                 icon: "🏠" },
  reseau:          { label: "Réseau",                     icon: "🌐" },
  moftal_vendor:   { label: "Vendeur",                    icon: "🛒" },
};

export const nomSecteur = (type?: string | null) => (type && TYPE_LABELS[type]?.label) || "Professionnel";
