import { trHors, origine } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import LogoPicker from "../components/LogoPicker";
import { normaliserLogo } from "../utils/logoImage";
import { PAGE_MAJ_PROFIL } from "../utils/profilPage";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";

const PRO_TYPES = [
  { id: "clinic",          label: "Clinique / Hôpital",              icon: "🏥", desc: "Recevez et gérez les rendez-vous des patients" },
  { id: "health_worker",   label: "Médecin / Agent de santé",        icon: "👨‍⚕️", desc: "Publiez vos consultations et services médicaux individuels" },
  { id: "school",          label: "École / Madrasa / Franco-arabe",  icon: "🏫", desc: "École, université, daroul ou école coranique : gérez élèves, notes, bulletins, frais et membres — en français ou en arabe" },
  { id: "mosque",          label: "Mosquée",                         icon: "🕌", desc: "Registre fidèles, dons/zakat, annonces, élèves Coran" },
  { id: "commerce",        label: "Commerce / Boutique",             icon: "🛒", desc: "Stock, ventes journalières, clients, crédits, caisse" },
  { id: "security_agency", label: "Agent / Agence de sécurité",      icon: "🛡️", desc: "Police, gendarmerie, pompiers ou agent privé — proposez vos services" },
  { id: "journalist",      label: "Journaliste",                     icon: "📰", desc: "Publiez des informations sur Terre Adam" },
  { id: "enterprise",      label: "Membre publiant (outils/opportunités)", icon: "🏢", desc: "Partagez des outils de travail ou des opportunités sur Activité" },
  { id: "restaurant",      label: "Restaurant",                      icon: "🍽️", desc: "Publiez votre menu, recevez des commandes et appels directs" },
  { id: "vendor",          label: "Vendeur",                         icon: "🛒", desc: "Vente directe de produits (primaire, secondaire, tertiaire)" },
  { id: "supplier",        label: "Fournisseur / Grossiste",         icon: "📦", desc: "Approvisionnement et gros pour les autres vendeurs" },
  { id: "producer",        label: "Entreprise de production",        icon: "🏭", desc: "Production / transformation de biens pour les échanges" },
  { id: "broker",          label: "Démarcheur / Location de maison", icon: "🏘️", desc: "Mise en relation pour location de maisons et biens tertiaires" },
  { id: "scientist",       label: "Chercheur / Scientifique",        icon: "🔬", desc: "Partagez vos travaux et publications" },
  { id: "ngo",             label: "ONG / Association",               icon: "🤝", desc: "Gérez vos projets humanitaires et bénévoles" },
  { id: "transport",       label: "Transport & Livraison",           icon: "🚗", desc: "Taxi, moto, camion ou livraison à domicile" },
  { id: "beauty",          label: "Beauté & Bien-être",              icon: "💈", desc: "Salon de coiffure, spa, institut de beauté" },
  { id: "artisan",         label: "Artisanat & Services",            icon: "🔧", desc: "Plombier, électricien, menuisier, soudeur, maçon" },
  { id: "lawyer",          label: "Avocat / Cabinet d'avocats",      icon: "⚖️", desc: "Rendez-vous de consultation, dossiers et clients de votre cabinet" },
  { id: "legal_advisor",   label: "Cabinet de conseil juridique",    icon: "📜", desc: "Contrats, création d'entreprise, démarches — recevez vos clients" },
  { id: "mairie",          label: "Mairie / État Civil",             icon: "🏛️", desc: "Gérez les mariages, naissances, décès et certificats de résidence" },
  { id: "reseau",          label: "Association / Réseau",            icon: "🌐", desc: "Association, comité, groupe communautaire — membres, projets, cotisations" },
];

// Couleur de secteur (même palette que l'Espace Gestion) pour générer un logo par défaut
const LOGO_COLORS: Record<string, string> = {
  clinic: "#1a8f1a", health_worker: "#059669", school: "#1a8f1a", mosque: "#1a8f1a",
  madrasa: "#0891b2", commerce: "#d97706", security_agency: "#475569", journalist: "#dc2626",
  enterprise: "#4f46e5", restaurant: "#ea580c", vendor: "#0891b2", supplier: "#0e7490",
  producer: "#7c3aed", broker: "#b45309", scientist: "#4338ca", ngo: "#e11d48",
  transport: "#1d4ed8", beauty: "#db2777", artisan: "#d97706", mairie: "#1d4ed8", reseau: "#2563eb",
  lawyer: "#7f1d1d", legal_advisor: "#7f1d1d",
};

const PRO_TYPE_INFO: Record<string, { expect: string; page: string }> = {
  clinic: {
    expect: "Nous attendons que vous proposiez des soins ou services médicaux (consultations, urgences, spécialités) et que vous acceptiez les demandes de rendez-vous des utilisateurs.",
    page: "Vous serez visible et publié sur la page **Santé** : les utilisateurs pourront vous trouver, voir vos services et prendre rendez-vous avec vous.",
  },
  health_worker: {
    expect: "Nous attendons que vous proposiez des consultations ou des soins médicaux (médecine générale, spécialités, sage-femme, infirmier…) et que vous acceptiez les rendez-vous des patients.",
    page: "Vous serez visible sur la page **Santé** (section Médecins) : les patients pourront trouver votre profil et prendre rendez-vous directement.",
  },
  security_agency: {
    expect: "Nous attendons que vous proposiez des services de sécurité adaptés à votre corps (surveillance, gardiennage, protection, secours) et que vous répondiez aux demandes de la communauté.",
    page: "Vous serez visible et publié sur la page **Sécurité** dans la section correspondant à votre type (policier, gendarme, pompier ou agent privé).",
  },
  journalist: {
    expect: "Nous attendons que vous publiiez des informations, reportages ou actualités utiles à la communauté, dans le respect de l'éthique et des faits.",
    page: "Vous serez visible et publié sur la page **Terre ADAM** (section Lieux / informations) : vos contenus pourront être diffusés aux utilisateurs de la plateforme.",
  },
  enterprise: {
    expect: "Nous attendons que vous proposiez des outils, services ou produits pour le travail et l'activité professionnelle (formations, conseil, équipements, etc.).",
    page: "Vous serez visible et publié sur la page **Activité** : les utilisateurs pourront découvrir vos offres et vous contacter ou prendre rendez-vous.",
  },
  school: {
    expect: "Nous attendons que vous proposiez des formations, cours ou accompagnement pédagogique et que vous gériez les demandes de rendez-vous ou d'inscription des utilisateurs.",
    page: "Vous serez visible et publié sur la page **Éducation** : les utilisateurs pourront voir vos formations et prendre rendez-vous ou s'inscrire à vos cours.",
  },
  restaurant: {
    expect: "Nous attendons que vous publiiez votre menu complet (plats, prix, descriptions), vos horaires d'ouverture et que vous soyez joignable par téléphone pour les commandes et réservations.",
    page: "Vous serez visible sur la page **Échanges Primaire** (section Restauration) : les clients pourront voir votre menu, vous appeler directement et passer une commande en précisant le jour et l'heure de récupération.",
  },
  supplier: {
    expect: "Nous attendons que vous proposiez des produits ou services en tant que fournisseur ou grossiste (approvisionnement des vendeurs, contrats réguliers, livraison en quantité).",
    page: "Vous serez visible et publié sur les pages **Échanges** (primaire, secondaire, tertiaire) comme fournisseur/grossiste : les vendeurs et entreprises pourront vous contacter pour s'approvisionner.",
  },
  vendor: {
    expect: "Nous attendons que vous vendiez directement des produits (aliments, vêtements, véhicules, matériaux, etc.) au détail ou en petite quantité, avec des annonces claires et à jour.",
    page: "Vous serez visible et publié dans les niveaux **Échanges Primaire / Secondaire / Tertiaire** selon vos produits, afin que les utilisateurs puissent facilement vous trouver et acheter.",
  },
  producer: {
    expect: "Nous attendons que vous produisiez, transformiez ou fabriquiez des biens (production agricole, ateliers, usines, artisanat organisé) pour les mettre à disposition dans les échanges.",
    page: "Vous serez visible et publié dans les pages **Échanges** en tant qu'entreprise de production, souvent mise en avant en bas des pages pour représenter les structures de production.",
  },
  broker: {
    expect: "Nous attendons que vous mettiez en relation des propriétaires et des locataires (maisons, appartements, biens tertiaires) de manière sérieuse et transparente.",
    page: "Vous serez visible surtout dans la page **Échanges Tertiaire** (location de maisons, biens tertiaires) comme démarcheur / agent, pour aider les utilisateurs à trouver un logement ou un bien à louer.",
  },
  scientist: {
    expect: "Nous attendons que vous partagiez des travaux, publications ou contenus scientifiques validés, dans un langage accessible, pour éclairer la communauté.",
    page: "Vous serez visible et publié sur la page **Science** : les utilisateurs pourront consulter vos contenus et vous contacter pour des échanges ou collaborations.",
  },
  ngo: {
    expect: "Nous attendons que vous présentiez vos projets humanitaires ou solidaires, vos besoins en bénévoles ou en dons, et que vous répondiez aux demandes de la communauté.",
    page: "Vous serez visible et publié sur la page **Solidarité** (onglet ONG) : les utilisateurs pourront découvrir vos actions et prendre rendez-vous ou vous contacter pour participer ou faire un don.",
  },
  transport: {
    expect: "Nous attendons que vous proposiez un service de transport fiable (taxi, moto, camion, livraison) avec vos zones desservies, vos tarifs et vos disponibilités.",
    page: "Vous serez visible sur la page **Transport & Livraison** : les utilisateurs pourront vous contacter, réserver une course ou demander une livraison directement depuis votre espace.",
  },
  beauty: {
    expect: "Nous attendons que vous proposiez vos services de beauté (coiffure, soins, maquillage, massage, spa) avec vos tarifs, vos horaires et vos disponibilités pour les rendez-vous.",
    page: "Vous serez visible sur la page **Beauté & Bien-être** : les clients pourront voir votre catalogue de soins et prendre rendez-vous directement depuis votre espace.",
  },
  lawyer: {
    expect: "Nous attendons que vous soyez avocat inscrit au Barreau, que vous présentiez vos domaines d'intervention et que vous acceptiez les demandes de rendez-vous de consultation.",
    page: "Vous serez visible sur la page **Juridique** : les clients pourront trouver votre cabinet par ville et par domaine, et prendre rendez-vous directement.",
  },
  legal_advisor: {
    expect: "Nous attendons que vous présentiez vos services de conseil juridique (contrats, création d'entreprise, démarches) avec vos horaires, et que vous acceptiez les demandes de rendez-vous.",
    page: "Vous serez visible sur la page **Juridique** (section Conseil juridique) : les clients pourront trouver votre cabinet et prendre rendez-vous directement.",
  },
  artisan: {
    expect: "Nous attendons que vous proposiez vos services artisanaux (plomberie, électricité, menuiserie, maçonnerie, soudure…) avec votre zone d'intervention, vos tarifs et vos disponibilités.",
    page: "Vous serez visible sur la page **Artisanat & Services** : les utilisateurs pourront vous contacter, demander un devis ou prendre rendez-vous pour une intervention.",
  },
  mosque: {
    expect: "Nous attendons que vous teniez un registre actif de vos fidèles, que vous publiiez des annonces (prières, événements, cours Coran) et que vous gériez les collectes de dons et zakat de façon transparente.",
    page: "Votre mosquée disposera d'un **espace de gestion interne** complet : registre des fidèles, madrasa Coran, collecte de dons/zakat, annonces envoyées par notification aux membres inscrits sur la plateforme.",
  },
  commerce: {
    expect: "Nous attendons que vous teniez votre stock à jour, enregistriez vos ventes quotidiennes, suiviez vos créances clients et mainteniez une caisse lisible pour vous et vos employés.",
    page: "Votre boutique disposera d'un **espace de gestion interne** complet : gestion du stock (alertes rupture), ventes journalières, caisse, suivi des crédits clients avec relance, et bilan mensuel simple.",
  },
  reseau: {
    expect: "Nous attendons que vous gériez une association, un comité ou un groupe communautaire organisé, avec des membres cotisants, des projets collectifs et des annonces régulières.",
    page: "Votre réseau disposera d'un **espace de gestion interne** : registre des membres, suivi des cotisations, gestion des projets, annonces visibles sur la plateforme.",
  },
};

const PRO_TYPE_IDS = new Set(PRO_TYPES.map((t) => t.id));

interface MenuItem {
  name: string;
  price: string;
  description: string;
  category: string;
}

const CUISINE_TYPES = [
  "Cuisine africaine", "Cuisine guinéenne", "Cuisine sénégalaise",
  "Cuisine malienne", "Cuisine ivoirienne", "Grillade / Braisé",
  "Fast food", "Cuisine internationale", "Cuisine asiatique",
  "Pizzeria", "Snack / Sandwicherie", "Boulangerie / Pâtisserie", "Autre"
];

const MENU_CATEGORIES = ["Entrée", "Plat principal", "Accompagnement", "Boisson", "Dessert", "Spécialité du jour"];

export default function InscriptionPro() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const typeFromUrl = searchParams.get("type") || "";
  const initialType = typeFromUrl && PRO_TYPE_IDS.has(typeFromUrl) ? typeFromUrl : "";

  const [selectedType, setSelectedType] = useState(initialType);
  const [planType, setPlanType] = useState<'visibility' | 'full' | ''>('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  // 60 % tant que le profil du propriétaire n'est pas à jour, 100 % ensuite
  const [validationPercent, setValidationPercent] = useState(100);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    name: "", description: "", address: "", city: "", country: "",
    phone: "", email: "", website: "", mediaUrl: "", justificatifDocument: "",
    services: "", specialties: "",
  });

  // Vérification du nom uniquement quand l'utilisateur quitte le champ (onBlur)
  type NomStatut = '' | 'checking' | 'disponible' | 'pris';
  const [nomStatut, setNomStatut] = useState<NomStatut>('');

  const verifierNom = async () => {
    const nom = form.name.trim();
    if (!nom || nom.length < 2) { setNomStatut(''); return; }
    setNomStatut('checking');
    try {
      const token = localStorage.getItem('token');
      const r = await fetch(
        `${API_BASE}/api/professionals/verifier-nom?nom=${encodeURIComponent(nom)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const d = await r.json();
      if (!r.ok || d.success === false) {
        setNomStatut('');
      } else {
        setNomStatut(d.disponible === true ? 'disponible' : 'pris');
      }
    } catch {
      setNomStatut('');
    }
  };
  const [subSector, setSubSector] = useState<"primaire" | "secondaire" | "tertiaire" | "">("");
  const [securityType, setSecurityType] = useState<"policier" | "gendarme" | "pompier" | "agent_prive" | "">("");

  const getServicesPlaceholder = () => {
    switch (selectedType) {
      case "security_agency": return tr("Ex: Gardiennage, Surveillance, Escorte VIP");
      case "health_worker": return tr("Ex: Consultation générale, Soins, Vaccination");
      case "clinic": return tr("Ex: Consultations, Urgences, Chirurgie");
      case "school": return tr("Ex: Maternelle, Primaire, Secondaire");
      case "ngo": return tr("Ex: Aide alimentaire, Formation, Santé communautaire");
      case "transport": return tr("Ex: Taxi, Moto, Livraison à domicile");
      case "beauty": return tr("Ex: Coiffure, Soins du visage, Massage");
      case "artisan": return tr("Ex: Plomberie, Électricité, Menuiserie");
      case "lawyer": return tr("Ex: Consultation, Assistance devant le tribunal, Rédaction d'actes");
      case "legal_advisor": return tr("Ex: Rédaction de contrats, Création d'entreprise, Recouvrement");
      default: return tr("Ex: Services proposés...");
    }
  };

  const getSpecialtiesPlaceholder = () => {
    switch (selectedType) {
      case "security_agency": return tr("Ex: Sécurité événementielle, Protection de personnalité, Intervention d'urgence");
      case "health_worker": return tr("Ex: Médecine générale, Pédiatrie, Gynécologie, Cardiologie");
      case "clinic": return tr("Ex: Cardiologie, Pédiatrie, Gynécologie, Neurologie");
      case "school": return tr("Ex: Mathématiques, Sciences, Langues, Sport");
      case "scientist": return tr("Ex: Biologie, Chimie, Physique, Informatique");
      case "lawyer": return tr("Ex: Droit foncier, Droit de la famille, Droit des affaires, Pénal");
      case "legal_advisor": return tr("Ex: Droit des affaires, Droit du travail, Fiscalité");
      default: return tr("Ex: Spécialités...");
    }
  };
  const [justificatifFileName, setJustificatifFileName] = useState("");
  const [showLogoPicker, setShowLogoPicker] = useState(false);
  // Logo en place à l'ouverture du générateur (rendu si on annule)
  const logoAvantPicker = useRef("");
  // Seule la dernière conversion compte (le générateur envoie chaque modification)
  const logoPickerSeq = useRef(0);
  const appliquerLogoGenere = (dataUrl: string) => {
    const seq = ++logoPickerSeq.current;
    normaliserLogo(dataUrl)
      .then(logo => {
        if (seq !== logoPickerSeq.current) return;
        setForm(f => ({ ...f, mediaUrl: logo }));
        setError(e => (/logo/.test(origine(e)) ? "" : e));
      })
      .catch(err => { if (seq === logoPickerSeq.current) setError(trHors(err.message)); });
  };

  // Types Échanges qui nécessitent un sous-secteur
  const NEEDS_SUBSECTOR = ["vendor", "supplier", "producer"];

  // Inscription simple partout, sauf pour les domaines très suivis par l'État
  // (santé, sécurité, éducation) et du juridique (contre les faux cabinets), qui
  // gardent un justificatif obligatoire dès le départ. Pour tous les autres
  // types, le compte se crée facilement et le profil peut être complété plus tard.
  const REQUIRES_JUSTIFICATIF = ["clinic", "health_worker", "school", "madrasa", "security_agency", "lawyer", "legal_advisor"];

  // Champs spécifiques restaurant
  const [cuisineType, setCuisineType] = useState("");
  const [openingHours, setOpeningHours] = useState("");
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuDraft, setMenuDraft] = useState<MenuItem>({ name: "", price: "", description: "", category: "Plat principal" });

  const addMenuItem = () => {
    if (!menuDraft.name.trim() || !menuDraft.price.trim()) return;
    setMenuItems(prev => [...prev, { ...menuDraft }]);
    setMenuDraft({ name: "", price: "", description: "", category: "Plat principal" });
  };

  const removeMenuItem = (idx: number) => {
    setMenuItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedType) { setError(tr("Veuillez choisir un type de compte.")); return; }
    if (!form.phone.trim()) { setError(tr("Le numéro de téléphone est obligatoire.")); return; }
    // Le logo est obligatoire : il représente l'établissement partout (gestion,
    // site client, listes, icône de l'app installée).
    if (!form.mediaUrl.trim()) {
      setError(tr("Le logo de votre établissement est obligatoire : importez votre logo ou cliquez sur « Choisir un logo »."));
      document.getElementById("champ-logo")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    // Le téléphone et le logo sont obligatoires (avec le type de compte) : la formule,
    // l'email, le nom, le justificatif et le
    // niveau d'échanges sont facultatifs à l'inscription et pourront être
    // complétés plus tard depuis le profil, pour ne pas alourdir l'inscription.
    if (form.name.trim() && nomStatut === 'pris') {
      setError(tr("Le nom « {nom} » est déjà utilisé. Veuillez en choisir un autre.", { nom: form.name.trim() }));
      return;
    }
    if (form.name.trim() && nomStatut === 'checking') {
      setError(tr("Vérification du nom en cours, attendez un instant..."));
      return;
    }
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("token");

      /** Liste de services ; pour un restaurant, les plats du menu */
      let services: (string | { name: string; price: string; description: string; category: string; available: boolean })[] = [];
      let specialties: string[] = [];

      if (selectedType === "restaurant") {
        // Menu stocké dans services (JSON objects)
        services = menuItems.map(m => ({
          name: m.name.trim(),
          price: m.price.trim(),
          description: m.description.trim(),
          category: m.category,
          available: true,
        }));
        // Cuisine + horaires dans specialties
        specialties = [];
        if (cuisineType) specialties.push(`Cuisine: ${cuisineType}`);
        if (openingHours.trim()) specialties.push(`Horaires: ${openingHours.trim()}`);
      } else {
        services = form.services ? form.services.split(",").map(s => s.trim()).filter(Boolean) : [];
        specialties = form.specialties ? form.specialties.split(",").map(s => s.trim()).filter(Boolean) : [];
        // Inclure le type de sécurité dans les spécialités
        if (selectedType === "security_agency" && securityType) {
          const secLabels: Record<string, string> = {
            policier: "👮 Policier",
            gendarme: "👮‍♂️ Gendarme",
            pompier: "🚒 Pompier",
            agent_prive: "🛡️ Agent de Sécurité Privée",
          };
          specialties.unshift(secLabels[securityType] || securityType);
        }
      }

      const res = await fetch(`${API_BASE}/api/professionals/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type: selectedType,
          planType: planType || 'visibility',
          subSector: NEEDS_SUBSECTOR.includes(selectedType) ? (subSector || "tertiaire") : (selectedType === "broker" ? "tertiaire" : undefined),
          name: form.name.trim() || `${PRO_TYPES.find(t => t.id === selectedType)?.label || "Professionnel"} - ${form.phone.trim()}`,
          description: [
            form.description.trim(),
            form.website.trim() ? `Site: ${form.website.trim()}` : "",
          ].filter(Boolean).join("\n"),
          address: form.address.trim(),
          city: form.city.trim(),
          country: form.country.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          photo: form.mediaUrl.trim(),
          justificatifDocument: form.justificatifDocument.trim() || undefined,
          services,
          specialties,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setValidationPercent(data.validationPercent ?? 100);
        setSuccess(true);
      } else {
        setError(trHors(data.message || "Erreur lors de l'inscription"));
      }
    } catch {
      setError(tr("Erreur de connexion au serveur"));
    } finally {
      setLoading(false);
    }
  };

  const inputCls = "w-full min-h-[44px] px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400 focus:border-orange-400";
  const labelCls = "block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1";

  if (success) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-8 max-w-md w-full text-center">
          <div className="text-6xl mb-4">✅</div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">{tr("Inscription envoyée !")}</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            {tr("Votre établissement est enregistré. Vous recevrez une notification dès que votre espace professionnel sera prêt.")}
          </p>
          {validationPercent < 100 && (
            <div className="mb-6 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-left">
              <p className="font-bold text-amber-800 dark:text-amber-200">{tr("Compte validé à")}{" "}{validationPercent} %</p>
              <div className="mt-2 h-2 rounded-full bg-amber-100 dark:bg-amber-900 overflow-hidden">
                <div className="h-full bg-amber-500" style={{ width: `${validationPercent}%` }} />
              </div>
              <p className="mt-2 text-sm text-amber-800 dark:text-amber-200">
                {tr("Pour le reste, mettez votre profil à jour : votre compte passera automatiquement à 100 %.")}
              </p>
              <button onClick={() => navigate(PAGE_MAJ_PROFIL)} className="mt-3 w-full min-h-[44px] px-4 py-2 rounded-lg font-semibold text-white bg-amber-500 hover:bg-amber-600">
                {tr("✏️ Mettre mon profil à jour")}
              </button>
            </div>
          )}
          <button onClick={() => navigate("/compte")} className="w-full min-h-[44px] px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors">
            {tr("Retour à mon espace")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-4xl mx-auto px-4 py-6 sm:py-8">
        <div className="flex items-center gap-3 mb-4">
          <button type="button" onClick={() => navigate("/compte")} className="min-h-[44px] px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg text-gray-700 dark:text-gray-200 font-medium transition-colors whitespace-nowrap shrink-0">
            {tr("← Retour")}
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">
            {tr("Inscription Professionnelle")}
          </h1>
        </div>

        {/* Bannière lancement du service */}
        <div className="mb-6 flex items-center gap-4 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-4 text-white shadow-md">
          <div className="text-4xl flex-shrink-0">🚀</div>
          <div className="flex-1 min-w-0">
            <div className="font-extrabold text-lg leading-tight">{tr("Lancez votre service sur Moftal")}</div>
            <div className="text-sm text-orange-100 mt-0.5">
              {tr("Remplissez ce formulaire, choisissez votre logo, puis validez : toutes les informations utiles vous attendront dans votre tableau de bord.")}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-2xl shadow-md ring-1 ring-gray-200 dark:ring-gray-700 p-6 sm:p-8">
          {/* Sélection du type */}
          {selectedType ? (
            <div className="mb-6 p-3 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <span className="text-sm font-medium text-gray-600 dark:text-gray-400">{tr("Vous vous inscrivez en tant que :")}</span>
              <p className="mt-1 text-lg font-semibold text-gray-900 dark:text-gray-100">
                {PRO_TYPES.find((t) => t.id === selectedType)?.icon} {tr(PRO_TYPES.find((t) => t.id === selectedType)?.label || "")}
              </p>
            </div>
          ) : (
            <div className="mb-6">
              <label className={labelCls}>{tr("Type de compte *")}</label>
              <select required value={selectedType} onChange={e => setSelectedType(e.target.value)}
                className="w-full min-h-[44px] px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500">
                <option value="">{tr("Choisir un type...")}</option>
                {PRO_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.icon} {tr(t.label)}</option>
                ))}
              </select>
            </div>
          )}

          {selectedType && PRO_TYPE_INFO[selectedType] && (
            <div className="mb-6 p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-3">
              <p className="text-sm font-medium text-blue-900 dark:text-blue-100">{tr("📋 Ce qu'on attend de vous :")}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{tr(PRO_TYPE_INFO[selectedType].expect)}</p>
              <p className="text-sm font-medium text-blue-900 dark:text-blue-100">{tr("📍 Où vous serez publié :")}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{tr(PRO_TYPE_INFO[selectedType].page).replace(/\*\*(.*?)\*\*/g, "$1")}</p>
            </div>
          )}

          {/* ── Choix de formule ── */}
          {selectedType === "health_worker" && (
            <p className="mb-6 p-4 rounded-2xl border-2 border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-sm text-gray-800 dark:text-gray-100">
              🌐 <strong>{tr("Visibilité + Rendez-vous")}</strong>{" "}{tr(": 10 000 GNF par mois, après 3 mois gratuits (20 000 GNF hors d'Afrique).")}
            </p>
          )}
          {selectedType && selectedType !== "health_worker" && (
            <div className="mb-6">
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-3">{tr("Quelle formule souhaitez-vous ?")}{" "}<span className="font-normal text-gray-400">{tr("(facultatif — Visibilité par défaut)")}</span></p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                {/* Option 1 : Visibilité + RDV */}
                <button
                  type="button"
                  onClick={() => setPlanType('visibility')}
                  className={`text-left p-4 rounded-2xl border-2 transition-all ${
                    planType === 'visibility'
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                      : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-2xl">🌐</span>
                    <span className="font-bold text-gray-900 dark:text-gray-100 text-sm">{tr("Visibilité + Rendez-vous")}</span>
                    {planType === 'visibility' && <span className="ml-auto w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">✓</span>}
                  </div>
                  <ul className="text-xs text-gray-600 dark:text-gray-300 space-y-1 mt-2">
                    <li>{tr("✅ Présent dans les pages publiques du site (ex. : Santé)")}</li>
                    <li>{tr("✅ Les clients vous trouvent et prennent rendez-vous")}</li>
                    <li className="text-gray-400">{tr("❌ Pas de gestion interne")}</li>
                    <li className="text-gray-400">{tr("❌ Pas de site ni d'application à vous")}</li>
                  </ul>
                  <div className="mt-3 text-xs font-bold text-blue-600 dark:text-blue-400">{tr("Formule de base — incluse")}</div>
                </button>

                {/* Option 2 : Visibilité + RDV + Gestion Interne */}
                <button
                  type="button"
                  onClick={() => setPlanType('full')}
                  className={`text-left p-4 rounded-2xl border-2 transition-all relative ${
                    planType === 'full'
                      ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/30'
                      : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:border-orange-300'
                  }`}
                >
                  <div className="absolute top-3 right-3 bg-orange-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">{tr("COMPLET")}</div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-2xl">🏢</span>
                    <span className="font-bold text-gray-900 dark:text-gray-100 text-sm">{tr("Visibilité + Gestion Interne")}</span>
                    {planType === 'full' && <span className="ml-auto w-5 h-5 rounded-full bg-orange-500 flex items-center justify-center text-white text-xs font-bold">✓</span>}
                  </div>
                  <ul className="text-xs text-gray-600 dark:text-gray-300 space-y-1 mt-2">
                    <li>{tr("✅ Tout de la formule 1 (pages publiques + rendez-vous)")}</li>
                    <li>{tr("✅ Votre propre site vitrine")}</li>
                    <li>{tr("✅ Tableau de bord complet")}</li>
                    <li>{tr("✅ Gestion stock, clients, personnel…")}</li>
                    <li>{tr("✅ Votre application à installer sur vos appareils")}</li>
                    <li>{tr("✅ Connexion continue avec vos clients")}</li>
                  </ul>
                  <div className="mt-3 text-xs font-bold text-orange-600 dark:text-orange-400">{tr("Formule complète — tous les outils de gestion")}</div>
                </button>

              </div>

            </div>
          )}

          {error && <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-lg text-sm">{trHors(error)}</div>}

          {/* ── Champs communs ── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelCls}>
                {selectedType === "restaurant" ? tr("Nom du restaurant") : tr("Nom de l'entreprise")}{" "}
                <span className="text-gray-400 font-normal">{tr("(optionnel, à compléter plus tard si besoin)")}</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={form.name}
                  onChange={e => { setForm({ ...form, name: e.target.value }); setNomStatut(''); }}
                  onBlur={verifierNom}
                  className={`${inputCls} ${nomStatut === 'pris' ? 'border-red-400 focus:ring-red-400' : nomStatut === 'disponible' ? 'border-green-400 focus:ring-green-400' : ''}`}
                  placeholder={selectedType === "restaurant" ? tr("Ex: Restaurant Chez Kadiatou") : tr("Ex : Boutique Barry & Fils")}
                />
                {nomStatut === 'checking' && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <div className="w-4 h-4 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>
              {nomStatut === 'pris' && (
                <p className="mt-1 text-sm text-red-600 font-semibold">
                  {tr("❌ Ce nom est déjà utilisé. Choisissez un autre nom.")}
                </p>
              )}
              {nomStatut === 'disponible' && (
                <p className="mt-1 text-sm text-green-600 font-semibold">
                  {tr("✅ Ce nom est disponible.")}
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>{tr("Description")}</label>
              <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={3}
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400"
                placeholder={selectedType === "restaurant" ? tr("Décrivez votre restaurant, ambiance, spécialités...") : tr("Décrivez votre activité...")} />
            </div>
            <div className="sm:col-span-2" id="champ-logo">
              <label className={labelCls}>
                {tr("Logo de votre établissement")}{" "}<span className="text-red-500">*</span>
              </label>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                {tr("📲 Ce logo sera l'icône de votre app sur les téléphones (le vôtre et celui de vos clients). Carré recommandé.")}
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input type="file" accept="image/*"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (!file) { setForm(f => ({ ...f, mediaUrl: "" })); return; }
                    setError("");
                    logoPickerSeq.current++; // un fichier importé remplace le logo généré
                    // Converti en PNG 512 px : aperçu garanti, et icône d'app valable sur tous les téléphones
                    normaliserLogo(file)
                      .then(logo => setForm(f => ({ ...f, mediaUrl: logo })))
                      .catch(err => { setForm(f => ({ ...f, mediaUrl: "" })); setError(trHors(err.message)); });
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 file:mr-3 file:py-2 file:px-4 file:rounded file:border-0 file:bg-orange-50 file:text-orange-700"
                />
                {selectedType && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!showLogoPicker) logoAvantPicker.current = form.mediaUrl;
                      setShowLogoPicker(v => !v);
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-lg border-2 border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-700 text-sm font-semibold whitespace-nowrap transition-colors"
                  >
                    {tr("🎨 Choisir un logo")}
                  </button>
                )}
              </div>
              {!form.mediaUrl && /logo/.test(origine(error)) && (
                <p className="mt-1.5 text-sm font-semibold text-red-600">{trHors(error)}</p>
              )}
              {!form.mediaUrl && (
                <p className="mt-1.5 text-xs text-gray-400">
                  {tr("Obligatoire. Pas encore de logo ? Cliquez sur « Choisir un logo » : vous pourrez en prendre un tout fait puis le modifier (texte, taille) en attendant de créer le vôtre.")}
                </p>
              )}
              {selectedType && showLogoPicker && (
                <LogoPicker
                  typeId={selectedType}
                  color={LOGO_COLORS[selectedType] || "#f59e0b"}
                  defaultText={form.name.trim() || PRO_TYPES.find(pt => pt.id === selectedType)?.label || ""}
                  matchText={form.description}
                  onCancel={() => {
                    // Annuler : on remet le logo qu'il y avait avant d'ouvrir le générateur
                    logoPickerSeq.current++;
                    setForm(f => ({ ...f, mediaUrl: logoAvantPicker.current }));
                    setShowLogoPicker(false);
                  }}
                  onChange={appliquerLogoGenere}
                  onConfirm={dataUrl => {
                    setShowLogoPicker(false);
                    appliquerLogoGenere(dataUrl);
                  }}
                />
              )}
              {form.mediaUrl && (
                <div className="mt-3 flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl overflow-hidden border-2 border-orange-200 bg-gray-100 flex-shrink-0">
                    <img src={form.mediaUrl} alt={tr("Aperçu logo")} className="w-full h-full object-contain" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-green-700">✅ {showLogoPicker ? tr("Logo retenu — il suit vos modifications") : tr("Logo chargé")}</p>
                    <p className="text-xs text-gray-500">{tr("Voici comment votre icône apparaîtra sur l'écran d'accueil")}</p>
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className={labelCls}>{tr("Adresse (quartier)")}</label>
              <input type="text" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} className={inputCls}
                placeholder={tr("Ex : quartier Madina, près du marché")} />
            </div>
            <div>
              <label className={labelCls}>{tr("Ville")}</label>
              <input type="text" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>{tr("Pays")}</label>
              <input type="text" value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>{tr("Téléphone *")}</label>
              <input type="tel" required value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className={inputCls}
                placeholder={selectedType === "restaurant" ? "Ex: 620 00 00 00" : ""} />
            </div>
            <div>
              <label className={labelCls}>{tr("Email")}{" "}<span className="font-normal text-gray-400">{tr("(facultatif)")}</span></label>
              <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={inputCls} />
            </div>

            {/* ── Choix du niveau Échanges (primaire / secondaire / tertiaire) ── */}
            {NEEDS_SUBSECTOR.includes(selectedType) && (
              <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-700 rounded-xl p-4">
                <label className="block text-sm font-semibold text-orange-800 dark:text-orange-300 mb-3">
                  {tr("Niveau d'échanges * — dans quelle section voulez-vous apparaître ?")}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {([
                    { value: "primaire",   icon: "🌾", label: "Primaire",   desc: "Agriculture, alimentation, matières premières" },
                    { value: "secondaire", icon: "🏭", label: "Secondaire",  desc: "Industrie, transformation, fabrication" },
                    { value: "tertiaire",  icon: "🛍️", label: "Tertiaire",   desc: "Services, commerce, distribution" },
                  ] as const).map(opt => (
                    <button key={opt.value} type="button"
                      onClick={() => setSubSector(opt.value)}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        subSector === opt.value
                          ? "border-orange-500 bg-orange-100 dark:bg-orange-800/40"
                          : "border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:border-orange-300"
                      }`}>
                      <div className="text-2xl mb-1">{opt.icon}</div>
                      <div className="font-semibold text-gray-900 dark:text-gray-100">{tr(opt.label)}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{tr(opt.desc)}</div>
                    </button>
                  ))}
                </div>
                {!subSector && (
                  <p className="text-xs text-orange-600 dark:text-orange-400 mt-2">{tr("Veuillez choisir un niveau pour continuer.")}</p>
                )}
              </div>
            )}

            {/* ── Type de sécurité (policier / gendarme / pompier / agent privé) ── */}
            {selectedType === "security_agency" && (
              <div className="sm:col-span-2 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-3">
                  {tr("Type de service de sécurité *")}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {([
                    { value: "policier",    icon: "👮",   label: "Policier" },
                    { value: "gendarme",    icon: "👮‍♂️",  label: "Gendarme" },
                    { value: "pompier",     icon: "🚒",   label: "Pompier" },
                    { value: "agent_prive", icon: "🛡️",   label: "Agent Privé" },
                  ] as const).map(opt => (
                    <button key={opt.value} type="button"
                      onClick={() => setSecurityType(opt.value)}
                      className={`p-3 rounded-xl border-2 text-center transition-all ${
                        securityType === opt.value
                          ? "border-slate-600 bg-slate-200 dark:bg-slate-700"
                          : "border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:border-slate-400"
                      }`}>
                      <div className="text-2xl mb-1">{opt.icon}</div>
                      <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{tr(opt.label)}</div>
                    </button>
                  ))}
                </div>
                {!securityType && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{tr("Veuillez choisir votre type de service.")}</p>
                )}
              </div>
            )}

            {/* ── Champs spécifiques restaurant ── */}
            {selectedType === "restaurant" && (
              <>
                <div>
                  <label className={labelCls}>{tr("Type de cuisine *")}</label>
                  <select value={cuisineType} onChange={e => setCuisineType(e.target.value)}
                    className="w-full min-h-[44px] px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400">
                    <option value="">{tr("— Choisir —")}</option>
                    {CUISINE_TYPES.map(c => <option key={c} value={c}>{tr(c)}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>{tr("Horaires d'ouverture")}</label>
                  <input type="text" value={openingHours} onChange={e => setOpeningHours(e.target.value)} className={inputCls}
                    placeholder={tr("Ex: Lun-Sam 8h-22h, Dim 10h-20h")} />
                </div>

                {/* Builder de menu */}
                <div className="sm:col-span-2">
                  <div className="p-4 bg-orange-50 dark:bg-orange-900/20 border-2 border-orange-200 dark:border-orange-700 rounded-xl">
                    <h3 className="font-bold text-orange-800 dark:text-orange-200 mb-4 flex items-center gap-2">
                      {tr("🍽️ Menu du restaurant")}
                      <span className="text-xs font-normal text-orange-600 dark:text-orange-400">({tr(menuItems.length > 1 ? "{n} plats" : "{n} plat", { n: menuItems.length })}{" "}{tr("ajouté(s)")})</span>
                    </h3>

                    {/* Formulaire d'ajout d'un plat */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{tr("Nom du plat *")}</label>
                        <input type="text" value={menuDraft.name} onChange={e => setMenuDraft(d => ({ ...d, name: e.target.value }))}
                          className="w-full min-h-[40px] px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400 text-sm"
                          placeholder={tr("Ex: Riz sauce arachide")} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{tr("Prix *")}</label>
                        <input type="text" value={menuDraft.price} onChange={e => setMenuDraft(d => ({ ...d, price: e.target.value }))}
                          className="w-full min-h-[40px] px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400 text-sm"
                          placeholder={tr("Ex: 15 000 GNF")} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{tr("Catégorie")}</label>
                        <select value={menuDraft.category} onChange={e => setMenuDraft(d => ({ ...d, category: e.target.value }))}
                          className="w-full min-h-[40px] px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400 text-sm">
                          {MENU_CATEGORIES.map(c => <option key={c} value={c}>{tr(c)}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{tr("Description (optionnel)")}</label>
                        <input type="text" value={menuDraft.description} onChange={e => setMenuDraft(d => ({ ...d, description: e.target.value }))}
                          className="w-full min-h-[40px] px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-orange-400 text-sm"
                          placeholder={tr("Ingrédients, précisions...")} />
                      </div>
                    </div>
                    <button type="button" onClick={addMenuItem}
                      disabled={!menuDraft.name.trim() || !menuDraft.price.trim()}
                      className="px-5 py-2 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-sm transition-colors">
                      {tr("➕ Ajouter ce plat au menu")}
                    </button>

                    {/* Liste des plats ajoutés */}
                    {menuItems.length > 0 && (
                      <div className="mt-4 space-y-2">
                        {menuItems.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between bg-white dark:bg-gray-800 rounded-lg px-4 py-2 border border-orange-100 dark:border-orange-800">
                            <div className="flex-1 min-w-0">
                              <span className="font-semibold text-gray-900 dark:text-gray-100 text-sm">{item.name}</span>
                              <span className="mx-2 text-gray-400">·</span>
                              <span className="text-orange-600 dark:text-orange-400 font-medium text-sm">{item.price}</span>
                              <span className="mx-2 text-gray-300">|</span>
                              <span className="text-xs text-gray-500 dark:text-gray-400">{item.category}</span>
                              {item.description && <p className="text-xs text-gray-400 truncate mt-0.5">{item.description}</p>}
                            </div>
                            <button type="button" onClick={() => removeMenuItem(idx)}
                              className="ml-3 text-red-400 hover:text-red-600 font-bold text-lg flex-shrink-0">×</button>
                          </div>
                        ))}
                      </div>
                    )}
                    {menuItems.length === 0 && (
                      <p className="mt-3 text-sm text-orange-600 dark:text-orange-400 italic">
                        {tr("Aucun plat ajouté — ajoutez au moins un plat pour que votre menu soit visible.")}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* ── Champs communs non-restaurant ── */}
            {selectedType !== "restaurant" && (
              <>
                <div>
                  <label className={labelCls}>{tr("Services (séparés par virgule)")}</label>
                  <input type="text" value={form.services} onChange={e => setForm({ ...form, services: e.target.value })}
                    className={inputCls} placeholder={getServicesPlaceholder()} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>{tr("Spécialités (séparées par virgule)")}</label>
                  <input type="text" value={form.specialties} onChange={e => setForm({ ...form, specialties: e.target.value })}
                    className={inputCls} placeholder={getSpecialtiesPlaceholder()} />
                </div>
              </>
            )}

            {/* Justificatif */}
            <div className="sm:col-span-2">
              <label className={labelCls}>
                {tr("Justificatif d'activité")}{" "}
                <span className="text-gray-400 font-normal">{tr("(optionnel, à ajouter plus tard si besoin)")}</span>
              </label>
              {REQUIRES_JUSTIFICATIF.includes(selectedType) && (
                // Un conseil, pas une erreur : couleur neutre
                <p className="text-xs text-blue-700 dark:text-blue-300 mb-1">
                  {tr("💡 Conseil : ce document prouve votre activité et rassure vos futurs clients. Vous pouvez aussi l'ajouter plus tard.")}
                </p>
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                {selectedType === "clinic" || selectedType === "health_worker"
                  ? tr("Diplôme médical, agrément sanitaire, autorisation d'exercice. PDF ou image. Max 10 Mo.")
                  : selectedType === "school"
                  ? tr("Autorisation d'ouverture d'établissement scolaire. PDF ou image. Max 10 Mo.")
                  : selectedType === "mairie"
                  ? tr("Document officiel attestant votre fonction. PDF ou image. Max 10 Mo.")
                  : selectedType === "security_agency"
                  ? tr("Agrément de sécurité, carte professionnelle ou autorisation. PDF ou image. Max 10 Mo.")
                  : selectedType === "lawyer"
                  ? tr("Carte professionnelle d'avocat ou attestation d'inscription au Barreau. PDF ou image. Max 10 Mo.")
                  : selectedType === "legal_advisor"
                  ? tr("Registre du commerce ou statuts du cabinet. PDF ou image. Max 10 Mo.")
                  : selectedType === "ngo"
                  ? tr("Récépissé d'enregistrement de l'ONG ou association. PDF ou image. Max 10 Mo.")
                  : selectedType === "restaurant"
                  ? tr("Autorisation d'exploitation, patente, ou photo du local. PDF ou image. Max 10 Mo.")
                  : tr("Diplôme, agrément, Kbis... PDF ou image. Max 10 Mo. Réservé à l'administrateur.")}
              </p>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) { setForm(f => ({ ...f, justificatifDocument: "" })); setJustificatifFileName(""); return; }
                  if (file.size > 10 * 1024 * 1024) { setError(tr("Le fichier ne doit pas dépasser 10 Mo.")); return; }
                  setError("");
                  const reader = new FileReader();
                  reader.onload = () => setForm(f => ({ ...f, justificatifDocument: String(reader.result) }));
                  reader.readAsDataURL(file);
                  setJustificatifFileName(file.name);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 file:mr-3 file:py-2 file:px-4 file:rounded file:border-0 file:bg-orange-50 file:text-orange-700"
              />
              {justificatifFileName && <p className="mt-1 text-sm text-green-600 dark:text-green-400">{tr("Fichier :")}{" "}{justificatifFileName}</p>}
            </div>
            {/* Site web : uniquement pour la formule Visibilité (sans gestion interne plateforme) */}
            {planType !== 'full' && (
              <div className="sm:col-span-2">
                <label className={labelCls}>{tr("Site web (optionnel)")}</label>
                <input type="url" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })}
                  className={inputCls} placeholder={tr("https://...")} />
              </div>
            )}
          </div>

          <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">
            {tr("Vérifiez votre logo et vos informations, puis validez votre inscription.")}
          </p>
          {/* L'erreur aussi à côté du bouton : sur téléphone, le haut du formulaire n'est pas visible */}
          {error && <div className="mt-6 p-3 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-lg text-sm font-semibold">⚠️ {error}</div>}
          <button type="submit" disabled={loading}
            className={`mt-6 w-full min-h-[44px] px-6 py-3 disabled:bg-gray-400 text-white font-semibold rounded-lg transition-colors shadow-sm ${
              selectedType === "restaurant" ? "bg-orange-500 hover:bg-orange-600" : "bg-blue-600 hover:bg-blue-700"
            }`}>
            {loading ? tr("Envoi en cours...") : tr("✅ Valider mon inscription")}
          </button>
        </form>
      </div>
    </div>
  );
}
