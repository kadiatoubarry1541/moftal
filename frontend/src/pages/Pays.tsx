import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { voirDernierMessage } from "../utils/dernierMessage";
import BoutonRetour from '../components/BoutonRetour';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { config } from '../config/api';
import { AudioRecorder } from '../components/AudioRecorder';
import ErreurChargement from "../components/ErreurChargement";
import type { MessageGroupe } from "../types/groupes";

const API_BASE_URL = config.API_BASE_URL || 'http://localhost:5002/api';

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  pays?: string;
  [key: string]: unknown;
}

interface RegionGroup {
  id: string;
  name: string;
  description: string;
  region: 'Communauté';
  members: string[];
  estMembre?: boolean;
  posts: RegionPost[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

interface RegionPost {
  id: string;
  author: string;
  authorName: string;
  content: string;
  type: 'text' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  likes: string[];
  comments: RegionComment[];
  createdAt: string;
}

interface RegionComment {
  id: string;
  author: string;
  authorName: string;
  content: string;
  createdAt: string;
}

interface ResidenceGroup {
  id: string;
  name: string;
  description: string;
  location: string;
  type: 'lieu1' | 'lieu2';
  members: string[];
  estMembre?: boolean;
  posts: ResidencePost[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

interface ResidencePost {
  id: string;
  author: string;
  authorName: string;
  content: string;
  type: 'text' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  likes: string[];
  comments: ResidenceComment[];
  createdAt: string;
}

interface ResidenceComment {
  id: string;
  author: string;
  authorName: string;
  content: string;
  createdAt: string;
}

const isoToFlagEmoji = (code: string): string =>
  code.toUpperCase().split('').map(c => String.fromCodePoint(c.charCodeAt(0) + 127397)).join('');

const COUNTRY_ISO: Record<string, string> = {
  // Afrique de l'Ouest
  'guinée': 'GN', 'guinee': 'GN', 'guinea': 'GN',
  'sénégal': 'SN', 'senegal': 'SN',
  'mali': 'ML',
  "côte d'ivoire": 'CI', "cote d'ivoire": 'CI', 'côte d ivoire': 'CI',
  'burkina faso': 'BF',
  'niger': 'NE',
  'nigeria': 'NG',
  'ghana': 'GH',
  'togo': 'TG',
  'bénin': 'BJ', 'benin': 'BJ',
  'sierra leone': 'SL',
  'liberia': 'LR',
  'gambie': 'GM',
  'guinée-bissau': 'GW', 'guinee-bissau': 'GW',
  'mauritanie': 'MR',
  'cap-vert': 'CV', 'cabo verde': 'CV',
  // Afrique Centrale
  'cameroun': 'CM',
  'congo': 'CG',
  'république démocratique du congo': 'CD', 'rdc': 'CD', 'congo (rdc)': 'CD',
  'centrafrique': 'CF', 'république centrafricaine': 'CF',
  'gabon': 'GA',
  'guinée équatoriale': 'GQ', 'guinee equatoriale': 'GQ',
  'sao tomé-et-principe': 'ST', 'sao tome': 'ST',
  'tchad': 'TD',
  // Afrique de l'Est
  'éthiopie': 'ET', 'ethiopie': 'ET',
  'kenya': 'KE',
  'tanzanie': 'TZ',
  'ouganda': 'UG',
  'rwanda': 'RW',
  'burundi': 'BI',
  'somalie': 'SO',
  'djibouti': 'DJ',
  'érythrée': 'ER', 'erythree': 'ER',
  'soudan': 'SD',
  'soudan du sud': 'SS',
  'madagascar': 'MG',
  'comores': 'KM',
  'seychelles': 'SC',
  'maurice': 'MU',
  // Afrique du Nord
  'maroc': 'MA',
  'algérie': 'DZ', 'algerie': 'DZ',
  'tunisie': 'TN',
  'libye': 'LY',
  'égypte': 'EG', 'egypte': 'EG',
  // Afrique Australe
  'afrique du sud': 'ZA',
  'zimbabwe': 'ZW',
  'zambie': 'ZM',
  'mozambique': 'MZ',
  'botswana': 'BW',
  'namibie': 'NA',
  'angola': 'AO',
  'malawi': 'MW',
  'lesotho': 'LS',
  'eswatini': 'SZ', 'swaziland': 'SZ',
  // Europe
  'france': 'FR',
  'belgique': 'BE',
  'suisse': 'CH',
  'allemagne': 'DE',
  'espagne': 'ES',
  'portugal': 'PT',
  'italie': 'IT',
  'royaume-uni': 'GB', 'angleterre': 'GB',
  'pays-bas': 'NL', 'hollande': 'NL',
  'suède': 'SE', 'suede': 'SE',
  'norvège': 'NO', 'norvege': 'NO',
  'danemark': 'DK',
  'finlande': 'FI',
  'pologne': 'PL',
  'autriche': 'AT',
  'grèce': 'GR', 'grece': 'GR',
  'roumanie': 'RO',
  'hongrie': 'HU',
  'bulgarie': 'BG',
  'serbie': 'RS',
  'croatie': 'HR',
  'ukraine': 'UA',
  'russie': 'RU',
  'irlande': 'IE',
  'islande': 'IS',
  'luxembourg': 'LU',
  'monaco': 'MC',
  'andorre': 'AD',
  'liechtenstein': 'LI',
  'saint-marin': 'SM',
  'vatican': 'VA',
  'malte': 'MT',
  'chypre': 'CY',
  'slovaquie': 'SK',
  'slovénie': 'SI', 'slovenie': 'SI',
  'tchéquie': 'CZ', 'tcheque': 'CZ',
  'estonie': 'EE',
  'lettonie': 'LV',
  'lituanie': 'LT',
  'moldavie': 'MD',
  'albanie': 'AL',
  'macédoine': 'MK', 'macedoine': 'MK',
  'bosnie-herzégovine': 'BA', 'bosnie': 'BA',
  'monténégro': 'ME', 'montenegro': 'ME',
  'kosovo': 'XK',
  'géorgie': 'GE', 'georgie': 'GE',
  'arménie': 'AM', 'armenie': 'AM',
  'azerbaïdjan': 'AZ', 'azerbaidjan': 'AZ',
  'bélarus': 'BY', 'belarus': 'BY',
  // Amériques
  'états-unis': 'US', 'etats-unis': 'US', 'usa': 'US',
  'canada': 'CA',
  'mexique': 'MX',
  'brésil': 'BR', 'bresil': 'BR',
  'argentine': 'AR',
  'colombie': 'CO',
  'venezuela': 'VE',
  'pérou': 'PE', 'perou': 'PE',
  'chili': 'CL',
  'équateur': 'EC', 'equateur': 'EC',
  'bolivie': 'BO',
  'paraguay': 'PY',
  'uruguay': 'UY',
  'cuba': 'CU',
  'haïti': 'HT', 'haiti': 'HT',
  'jamaïque': 'JM', 'jamaique': 'JM',
  'panama': 'PA',
  'costa rica': 'CR',
  'guatemala': 'GT',
  'honduras': 'HN',
  'nicaragua': 'NI',
  'salvador': 'SV',
  'dominique': 'DM',
  'trinidad-et-tobago': 'TT',
  'guyana': 'GY',
  'suriname': 'SR',
  // Asie
  'chine': 'CN',
  'japon': 'JP',
  'corée du sud': 'KR',
  'corée du nord': 'KP',
  'inde': 'IN',
  'pakistan': 'PK',
  'bangladesh': 'BD',
  'afghanistan': 'AF',
  'iran': 'IR',
  'irak': 'IQ',
  'syrie': 'SY',
  'turquie': 'TR',
  'arabie saoudite': 'SA',
  'émirats arabes unis': 'AE', 'emirats arabes unis': 'AE',
  'qatar': 'QA',
  'koweït': 'KW', 'koweit': 'KW',
  'oman': 'OM',
  'yémen': 'YE', 'yemen': 'YE',
  'jordanie': 'JO',
  'liban': 'LB',
  'israël': 'IL', 'israel': 'IL',
  'palestine': 'PS',
  'bahreïn': 'BH', 'bahrein': 'BH',
  'vietnam': 'VN',
  'thaïlande': 'TH', 'thailande': 'TH',
  'philippines': 'PH',
  'indonésie': 'ID', 'indonesie': 'ID',
  'malaisie': 'MY',
  'singapour': 'SG',
  'cambodge': 'KH',
  'laos': 'LA',
  'myanmar': 'MM', 'birmanie': 'MM',
  'népal': 'NP', 'nepal': 'NP',
  'sri lanka': 'LK',
  'maldives': 'MV',
  'mongolie': 'MN',
  'kazakhstan': 'KZ',
  'ouzbékistan': 'UZ', 'ouzbekistan': 'UZ',
  'tadjikistan': 'TJ',
  'kirghizistan': 'KG',
  'turkménistan': 'TM', 'turkmenistan': 'TM',
  // Océanie
  'australie': 'AU',
  'nouvelle-zélande': 'NZ', 'nouvelle-zelande': 'NZ',
  'papouasie-nouvelle-guinée': 'PG',
  'fidji': 'FJ',
  'vanuatu': 'VU',
  'samoa': 'WS',
  'tonga': 'TO',
};

const normalizeStr = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

const getCountryFlag = (pays: string): { emoji: string; label: string } | null => {
  if (!pays) return null;
  const key = normalizeStr(pays);
  // 1. Correspondance exacte (normalisé sans accents)
  let iso = COUNTRY_ISO[key];
  // 2. Correspondance exacte (minuscule brut)
  if (!iso) iso = COUNTRY_ISO[pays.toLowerCase().trim()];
  // 3. Correspondance partielle — ex: "Guinée Conakry" → "guinée"
  if (!iso) {
    for (const [countryKey, countryIso] of Object.entries(COUNTRY_ISO)) {
      const normKey = normalizeStr(countryKey);
      if (key.includes(normKey) || normKey.includes(key)) {
        iso = countryIso;
        break;
      }
    }
  }
  if (!iso) return null;
  return { emoji: isoToFlagEmoji(iso), label: pays };
};

export default function Pays() {
  const { tr } = useTraduction()
  // Le serveur n'a pas répondu : on l'affiche (jamais de fausses données)
  const [erreurChargement, setErreurChargement] = useState(false);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [activeTab, setActiveTab] = useState<'residence' | 'Communauté'>('residence');
  const [residenceActiveTab, setResidenceActiveTab] = useState<'lieu1' | 'lieu2'>('lieu1');
  const [regionGroups, setRegionGroups] = useState<RegionGroup[]>([]);
  const [residenceGroups, setResidenceGroups] = useState<ResidenceGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedGroup, setSelectedGroup] = useState<RegionGroup | null>(null);
  const [selectedResidenceGroup, setSelectedResidenceGroup] = useState<ResidenceGroup | null>(null);
  const [residenceMessages, setResidenceMessages] = useState<MessageGroupe[]>([]);
  const [regionMessages, setRegionMessages] = useState<MessageGroupe[]>([]);
  const messagesEndRefResidence = useRef<HTMLDivElement>(null);
  const messagesEndRefRegion = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();


  const [newResidencePost, setNewResidencePost] = useState({
    content: '',
    type: 'text' as 'text' | 'image' | 'video' | 'audio',
    category: 'information' as 'information' | 'rencontre' | 'deces' | 'reunion',
    mediaFile: null as File | null
  });

  const [newRegionPost, setNewRegionPost] = useState({
    content: '',
    type: 'text' as 'text' | 'image' | 'video' | 'audio',
    category: 'information' as 'information' | 'rencontre' | 'deces' | 'reunion',
    mediaFile: null as File | null
  });

  // Fonction helper pour obtenir le logo selon la catégorie
  const getCategoryLogo = (category: string) => {
    switch (category) {
      case 'information':
        return 'ℹ️';
      case 'rencontre':
        return '🤝';
      case 'deces':
        return '🕯️';
      case 'reunion':
        return '👥';
      default:
        return 'ℹ️';
    }
  };

  // Fonction helper pour obtenir le nom de la catégorie
  const getCategoryName = (category: string) => {
    switch (category) {
      case 'information':
        return 'Information';
      case 'rencontre':
        return 'Rencontre';
      case 'deces':
        return 'Décès';
      case 'reunion':
        return 'Réunion';
      default:
        return 'Information';
    }
  };

  useEffect(() => {
    const session = localStorage.getItem("session_user");
    if (!session) {
      navigate("/login");
      return;
    }

    try {
      const parsed = JSON.parse(session);
      const user = parsed.userData || parsed;
      if (!user || !user.numeroH) {
        navigate("/login");
        return;
      }

      setUserData(user);
      loadData();

      // Récupère les données fraîches du profil pour avoir le champ pays à jour
      const token = localStorage.getItem("token") || user.token;
      if (token) {
        fetch(`${API_BASE_URL}/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
          .then(r => r.ok ? r.json() : null)
          .then(data => {
            if (data?.success && data.user) {
              setUserData(prev => prev ? { ...prev, ...data.user } : data.user);
            }
          })
          .catch(() => {});
      }
    } catch {
      navigate("/login");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  const loadData = async () => {
    try {
      setLoading(true);
      await Promise.all([
        loadRegionGroups(),
        loadResidenceGroups()
      ]);
    } catch (error) {
      console.error('Erreur lors du chargement des données:', error);
    } finally {
      setLoading(false);
    }
  };

  // Adhésion automatique à l'ouverture de la page : une seule demande par groupe, sans
  // fenêtre d'alerte (la page se charge plusieurs fois : la même alerte s'affichait 5 fois).
  const adhesions = useRef(new Map<string, Promise<unknown>>());
  const adhererUneFois = (adresse: string) => {
    let demande = adhesions.current.get(adresse);
    if (!demande) {
      demande = fetch(adresse, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem("token")}`, 'Content-Type': 'application/json' }
      }).catch(() => { adhesions.current.delete(adresse); });
      adhesions.current.set(adresse, demande);
    }
    return demande;
  };

  const loadRegionGroups = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/regions/groups`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      // Serveur injoignable : on le dit (jamais de faux groupe)
      const data = response.ok ? await response.json().catch((): null => null) : null;
      if (!data) { setRegionGroups([]); setErreurChargement(true); return; }
      const groups: RegionGroup[] = data.groups || [];
      
      // Filtrer les groupes par région active
      const filtered = groups.filter(g => g.region === activeTab);
      
      // Aucun groupe pour cette région : liste vide
      if (filtered.length === 0) {
        setRegionGroups([]);
        return;
      }
      
      setRegionGroups(filtered);
      
      // Auto-sélectionner le premier groupe pour permettre la publication directe
      const currentSelectedRegion = selectedGroup?.region;
      
      // Si pas de groupe sélectionné OU le groupe sélectionné ne correspond pas à la région actuelle
      if (filtered.length > 0 && (!selectedGroup || currentSelectedRegion !== activeTab)) {
        const firstGroup = filtered[0];
        // Rejoindre automatiquement le groupe si pas déjà membre
        if (!firstGroup.members.includes(userData?.numeroH || '')) {
          try {
            await adhererUneFois(`${API_BASE_URL}/regions/groups/${firstGroup.id}/join`);
            // Recharger les groupes après avoir rejoint
            const updatedResponse = await fetch(`${API_BASE_URL}/regions/groups`, {
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
              }
            });
            if (updatedResponse.ok) {
              const updatedData = await updatedResponse.json();
              const updatedGroups = updatedData.groups || groups;
              const updatedFiltered = updatedGroups.filter((g: RegionGroup) => g.region === activeTab);
              setRegionGroups(updatedFiltered);
              const updatedGroup = updatedFiltered.find((g: RegionGroup) => g.id === firstGroup.id) || firstGroup;
              setSelectedGroup(updatedGroup);
            } else {
              setSelectedGroup(firstGroup);
      }
    } catch {
            // Si erreur, sélectionner quand même le groupe
            setSelectedGroup(firstGroup);
          }
        } else {
          setSelectedGroup(firstGroup);
        }
      } else if (filtered.length > 0 && selectedGroup && currentSelectedRegion === activeTab) {
        // Mettre à jour le groupe sélectionné si les données ont changé
        const updatedGroup = filtered.find((g: RegionGroup) => g.id === selectedGroup.id);
        if (updatedGroup) {
          setSelectedGroup(updatedGroup);
        }
      }
    } catch {
      setRegionGroups([]);
      setErreurChargement(true);
    }
  };



  const handleJoinGroup = async (groupId: string) => {
    const group = regionGroups.find(g => g.id === groupId);
    if (group) {
      // Rejoindre automatiquement le groupe si pas déjà membre
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/regions/groups/${groupId}/join`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        loadRegionGroups();
      } else {
        alert(trHors(data.message || 'Impossible de rejoindre ce groupe pour le moment.'));
      }
    } catch (error) {
      console.error('Erreur lors de l\'adhésion au groupe:', error);
      alert(tr("Impossible de rejoindre ce groupe : vérifiez votre connexion."));
    }
      setSelectedGroup(group);
    }
  };

  const loadRegionMessages = async () => {
    if (!selectedGroup) return;
    
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/regions/groups/${selectedGroup.id}/messages`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setRegionMessages((data.messages || []).reverse());
        // Scroller vers le bas après le chargement
        setTimeout(() => {
          voirDernierMessage(messagesEndRefRegion.current, (data.messages || []).length);
        }, 100);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des messages:', error);
    }
  };

  const sendRegionMessage = async () => {
    if (!selectedGroup) {
      alert(tr("Veuillez sélectionner un groupe"));
      return;
    }
    
    if (newRegionPost.type === 'text' && !newRegionPost.content.trim()) {
      alert(tr("Veuillez entrer un message"));
      return;
    }
    
    if (newRegionPost.type !== 'text' && !newRegionPost.mediaFile) {
      alert(tr("Veuillez sélectionner un fichier média"));
      return;
    }
    
    console.log('Envoi du message:', {
      type: newRegionPost.type,
      hasFile: !!newRegionPost.mediaFile,
      fileName: newRegionPost.mediaFile?.name,
      category: newRegionPost.category
    });
    
    try {
      const formData = new FormData();
      formData.append('content', newRegionPost.content);
      formData.append('messageType', newRegionPost.type);
      formData.append('category', newRegionPost.category);
      
      if (newRegionPost.mediaFile) {
        formData.append('media', newRegionPost.mediaFile);
      }
      
      const token = localStorage.getItem("token");
      
      console.log('URL de l\'API:', `${API_BASE_URL}/regions/groups/${selectedGroup.id}/messages`);
      console.log('Type de message:', newRegionPost.type);
      console.log('Fichier média:', newRegionPost.mediaFile?.name || 'Aucun');
      
      const response = await fetch(`${API_BASE_URL}/regions/groups/${selectedGroup.id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.message) {
          setNewRegionPost({ content: '', type: 'text', category: 'information', mediaFile: null });
          // Recharger tous les messages pour que tout le monde voie le nouveau message
          await loadRegionMessages();
          // Scroller vers le bas après l'envoi
          setTimeout(() => {
            voirDernierMessage(messagesEndRefRegion.current);
          }, 100);
        } else {
          alert(tr("Erreur lors de l'envoi du message"));
        }
      } else {
        const errorData = await response.json().catch(() => ({ message: 'Erreur lors de l\'envoi du message' }));
        console.error('Erreur serveur:', errorData);
        alert(errorData.message || `Erreur ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      console.error('Erreur lors de l\'envoi du message:', error);
      console.error('Type d\'erreur:', (error as Error).name);
      console.error('Message d\'erreur:', (error as Error).message);
      
      if ((error as Error).message === 'Failed to fetch' || (error as Error).name === 'TypeError' || (error as Error).message?.includes('fetch')) {
        alert(tr("Connexion impossible : votre message n'est pas envoyé. Vérifiez votre connexion, puis réessayez."));
      } else {
        alert(`${tr("Erreur")} : ${(error as Error).message || tr("Impossible d'envoyer le message. Vérifiez votre connexion.")}`);
      }
    }
  };

  useEffect(() => {
    if (selectedGroup) {
      loadRegionMessages();
      // Optimisation : Augmenter l'intervalle à 10 secondes et vérifier la visibilité
      const interval = setInterval(() => {
        // Ne recharger que si la page est visible et active
        if (document.visibilityState === 'visible' && !document.hidden) {
          loadRegionMessages();
        }
      }, 10000); // Augmenté de 5s à 10s pour réduire la charge
      return () => clearInterval(interval);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [selectedGroup]);

  const loadResidenceGroups = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/residences/groups?type=${residenceActiveTab}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      // Serveur injoignable : on le dit (jamais de faux groupe)
      const data = response.ok ? await response.json().catch((): null => null) : null;
      if (!data) { setResidenceGroups([]); setErreurChargement(true); return; }
      const groups: ResidenceGroup[] = data.groups || [];
      
      setResidenceGroups(groups);
      
      // Auto-sélectionner le premier groupe pour permettre la publication directe
      // Vérifier si le groupe sélectionné actuel correspond encore au type d'onglet
      const currentSelectedType = selectedResidenceGroup?.type;
      
      // Si pas de groupe sélectionné OU le groupe sélectionné ne correspond pas à l'onglet actuel
      if (groups.length > 0 && (!selectedResidenceGroup || currentSelectedType !== residenceActiveTab)) {
        const firstGroup = groups[0];
        // Rejoindre automatiquement le groupe si pas déjà membre
        if (!(firstGroup.estMembre ?? firstGroup.members.includes(userData?.numeroH || ''))) {
          try {
            await adhererUneFois(`${API_BASE_URL}/residences/groups/${firstGroup.id}/join`);
            // Recharger les groupes après avoir rejoint
            const updatedResponse = await fetch(`${API_BASE_URL}/residences/groups?type=${residenceActiveTab}`, {
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
              }
            });
            if (updatedResponse.ok) {
              const updatedData = await updatedResponse.json();
              const updatedGroups = updatedData.groups || groups;
              setResidenceGroups(updatedGroups);
              const updatedGroup = updatedGroups.find((g: ResidenceGroup) => g.id === firstGroup.id) || firstGroup;
              setSelectedResidenceGroup(updatedGroup);
            } else {
              setSelectedResidenceGroup(firstGroup);
            }
          } catch {
            // Si erreur, sélectionner quand même le groupe
            setSelectedResidenceGroup(firstGroup);
          }
        } else {
          setSelectedResidenceGroup(firstGroup);
        }
      } else if (groups.length > 0 && selectedResidenceGroup && currentSelectedType === residenceActiveTab) {
        // Mettre à jour le groupe sélectionné si les données ont changé
        const updatedGroup = groups.find((g: ResidenceGroup) => g.id === selectedResidenceGroup.id);
        if (updatedGroup) {
          setSelectedResidenceGroup(updatedGroup);
        }
      }
    } catch {
      setResidenceGroups([]);
      setErreurChargement(true);
    }
  };

  useEffect(() => {
    if (!userData) return; // Attendre que userData soit chargé
    
    if (activeTab === 'residence') {
      loadResidenceGroups();
    } else {
      // Recharger les groupes régionaux quand on change d'onglet régional
      loadRegionGroups();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [residenceActiveTab, activeTab, userData]);




  const joinResidenceGroup = async (groupId: string) => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/residences/groups/${groupId}/join`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ numeroH: userData?.numeroH })
      });
      
      if (response.ok) {
        loadResidenceGroups();
      } else {
        const d = await response.json().catch(() => ({}));
        alert(trHors(d.message || "L'action n'a pas été enregistrée. Réessayez."));
      }
    } catch {
      alert(tr("Connexion impossible : l'action n'a pas été enregistrée. Réessayez."));
    }
  };

  const loadResidenceMessages = async () => {
    if (!selectedResidenceGroup) return;
    
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE_URL}/residences/groups/${selectedResidenceGroup.id}/messages`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setResidenceMessages((data.messages || []).reverse());
        // Scroller vers le bas après le chargement
        setTimeout(() => {
          voirDernierMessage(messagesEndRefResidence.current, (data.messages || []).length);
        }, 100);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des messages:', error);
    }
  };

  const sendResidenceMessage = async () => {
    if (!selectedResidenceGroup) {
      alert(tr("Veuillez sélectionner un groupe"));
      return;
    }
    
    if (newResidencePost.type === 'text' && !newResidencePost.content.trim()) {
      alert(tr("Veuillez entrer un message"));
      return;
    }
    
    if (newResidencePost.type !== 'text' && !newResidencePost.mediaFile) {
      alert(tr("Veuillez sélectionner un fichier média"));
      return;
    }
    
    console.log('Envoi du message:', {
      type: newResidencePost.type,
      hasFile: !!newResidencePost.mediaFile,
      fileName: newResidencePost.mediaFile?.name,
      category: newResidencePost.category
    });
    
    try {
      const formData = new FormData();
      formData.append('content', newResidencePost.content);
      formData.append('messageType', newResidencePost.type);
      formData.append('category', newResidencePost.category);
      
      if (newResidencePost.mediaFile) {
        formData.append('media', newResidencePost.mediaFile);
      }
      
      const token = localStorage.getItem("token");
      
      console.log('URL de l\'API:', `${API_BASE_URL}/residences/groups/${selectedResidenceGroup.id}/messages`);
      console.log('Type de message:', newResidencePost.type);
      console.log('Fichier média:', newResidencePost.mediaFile?.name || 'Aucun');
      
      const response = await fetch(`${API_BASE_URL}/residences/groups/${selectedResidenceGroup.id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.message) {
          setNewResidencePost({ content: '', type: 'text', category: 'information', mediaFile: null });
          // Recharger tous les messages pour que tout le monde voie le nouveau message
          await loadResidenceMessages();
          // Scroller vers le bas après l'envoi
          setTimeout(() => {
            voirDernierMessage(messagesEndRefResidence.current);
          }, 100);
        } else {
          alert(tr("Erreur lors de l'envoi du message"));
        }
      } else {
        const errorData = await response.json().catch(() => ({ message: 'Erreur lors de l\'envoi du message' }));
        console.error('Erreur serveur:', errorData);
        alert(errorData.message || `Erreur ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      console.error('Erreur lors de l\'envoi du message:', error);
      console.error('Type d\'erreur:', (error as Error).name);
      console.error('Message d\'erreur:', (error as Error).message);
      
      if ((error as Error).message === 'Failed to fetch' || (error as Error).name === 'TypeError' || (error as Error).message?.includes('fetch')) {
        alert(tr("Connexion impossible : votre message n'est pas envoyé. Vérifiez votre connexion, puis réessayez."));
      } else {
        alert(`${tr("Erreur")} : ${(error as Error).message || tr("Impossible d'envoyer le message. Vérifiez votre connexion.")}`);
      }
    }
  };

  useEffect(() => {
    if (selectedResidenceGroup) {
      loadResidenceMessages();
      // Optimisation : Augmenter l'intervalle à 10 secondes et vérifier la visibilité
      const interval = setInterval(() => {
        // Ne recharger que si la page est visible et active
        if (document.visibilityState === 'visible' && !document.hidden) {
          loadResidenceMessages();
        }
      }, 10000); // Augmenté de 5s à 10s pour réduire la charge
      return () => clearInterval(interval);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [selectedResidenceGroup]);

  const filteredGroups = regionGroups.filter(group => group.region === activeTab);

  const getRegionIcon = (region: string) => {
    const icons: { [key: string]: string } = {
      'Communauté': '🌍'
    };
    return icons[region] || '🌍';
  };


  if (loading) {
    return (
      <div className="relative min-h-screen bg-gray-50 flex items-center justify-center">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">{tr("Chargement des régions...")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <ErreurChargement visible={erreurChargement} onRetry={() => { setErreurChargement(false); loadRegionGroups(); loadResidenceGroups(); }} />
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between items-center py-6 gap-3">
            <div className="flex items-center gap-2 sm:gap-4">
              <div className="w-10 h-8 sm:w-14 sm:h-10 md:w-16 md:h-12 rounded-lg sm:rounded-xl flex items-center justify-center shadow-lg overflow-hidden flex-shrink-0">
                <div className="w-full h-full flex rounded">
                  <div className="w-1/3 bg-[#CE1126]"></div>
                  <div className="w-1/3 bg-[#FCD116]"></div>
                  <div className="w-1/3 bg-[#009460]"></div>
                </div>
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-gray-900 dark:text-gray-100">{tr("Pays")}</h1>
              </div>
            </div>
            <div className="flex space-x-4">
      <button
                onClick={() => navigate('/moi')}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
      >
        {tr("← Retour")}
      </button>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <nav className="flex space-x-8 overflow-x-auto">
            {[
              { id: 'residence', label: 'Cercle', icon: '🏠' },
              { id: 'Communauté', label: 'Centre', icon: '🌍' }
            ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`py-4 px-1 border-b-2 font-medium text-sm whitespace-nowrap flex items-center gap-2 ${
                activeTab === tab.id
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
              }`}
            >
              <span className="mr-2">{tab.icon}</span>
              {tr(tab.label)}
            </button>
          ))}
          </nav>
        </div>
      </div>

      {/* Bandeau pays — drapeau automatique selon le pays du compte */}
      {userData?.pays && (() => {
        const flag = getCountryFlag(userData.pays);
        return (
          <div className="bg-white border-b shadow-sm">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
              <div className="flex items-center gap-4">
                <span style={{ fontSize: 56, lineHeight: 1 }}>
                  {flag ? flag.emoji : '🌍'}
                </span>
                <div>
                  <p className="text-xs text-gray-400 font-medium uppercase tracking-widest">{tr("Pays")}</p>
                  <p className="text-xl font-bold text-gray-900">{userData.pays}</p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 pb-6">
        {activeTab === 'residence' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl shadow-sm border-l-4 border-l-green-500 border border-slate-200 p-4 hover:shadow-md transition-shadow duration-200">
              {/* Onglets */}
              <div className="flex gap-2 mb-4 flex-wrap">
                {[
                  { id: 'lieu1', label: 'Cercle 1', icon: '🏠' },
                  { id: 'lieu2', label: 'Cercle 2', icon: '🏘️' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setResidenceActiveTab(tab.id as typeof residenceActiveTab)}
                    className={`px-4 py-2 rounded-lg font-medium transition-colors duration-200 flex items-center gap-2 ${
                      residenceActiveTab === tab.id
                        ? 'bg-green-600 text-white'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    <span>{tab.icon}</span>
                    {tr(tab.label)}
                  </button>
                ))}
              </div>


              {/* Liste des organisations - Cachée si un groupe est sélectionné pour simplifier */}
              {!selectedResidenceGroup && (
                <div className="space-y-2 mb-6">
                  {residenceGroups.length > 0 ? (
                    residenceGroups.map((group) => (
                      <div
                        key={group.id}
                        onClick={async () => {
                          // Rejoindre automatiquement le groupe si pas déjà membre
                          if (!(group.estMembre ?? group.members.includes(userData?.numeroH || ''))) {
                            await joinResidenceGroup(group.id);
                          }
                          setSelectedResidenceGroup(group);
                    }}
                        className="bg-white rounded-lg shadow-sm p-4 border border-gray-200 cursor-pointer hover:bg-gray-50 transition-colors"
                      >
                        <h3 className="font-semibold text-gray-900">{group.name}</h3>
                </div>
                    ))
                  ) : (
                    <div className="text-center py-8">
                      <div className="text-6xl mb-4">🏠</div>
                      <p className="text-gray-500 mb-4">{tr("Aucun Organisation pour ce lieu de résidence")}</p>
                      <p className="text-sm text-gray-400">{tr("Les organisations sont créées automatiquement lors de l'enregistrement des utilisateurs")}</p>
              </div>
                  )}
                </div>
              )}

              {/* Interface de publication - Affichée directement sans header */}
              {selectedResidenceGroup && (
                <div className="mt-4 bg-white rounded-lg shadow-lg overflow-hidden" style={{ minHeight: '500px', maxHeight: '70vh', display: 'flex', flexDirection: 'column' }}>
                  {/* Zone de messages */}
                  <div className="flex-1 overflow-y-auto bg-gray-100 p-4" style={{ minHeight: '300px', maxHeight: 'calc(70vh - 200px)' }}>
                    {residenceMessages.length === 0 ? (
                      <div className="text-center text-gray-500 py-8">
                        <p>{tr("Aucun message pour le moment.")}</p>
                    </div>
                    ) : (
                      residenceMessages.map((msg) => {
                        const isMyMessage = msg.numeroH === userData?.numeroH;
                        return (
                          <div
                            key={msg.id}
                            className={`mb-4 flex ${isMyMessage ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg ${
                                isMyMessage
                                  ? 'bg-green-500 text-white'
                                  : 'bg-white text-gray-900'
                              }`}
                            >
                              {!isMyMessage && (
                                <p className="text-xs font-semibold mb-1 opacity-75">{msg.authorName || msg.numeroH}</p>
                              )}
                              {/* Logo et nom de la catégorie */}
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-sm">{getCategoryLogo(msg.category || 'information')}</span>
                                <span className={`text-xs font-medium ${isMyMessage ? 'text-green-100' : 'text-gray-600'}`}>
                                  {getCategoryName(msg.category || 'information')}
                                </span>
                  </div>
                              {msg.messageType === 'text' && msg.content && (
                                <p className="text-sm">{msg.content}</p>
                              )}
                              {msg.messageType === 'image' && msg.mediaUrl && (
                                <img
                                  src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                  alt={tr("Image")}
                                  className="max-w-full h-auto rounded-lg mb-1"
                                />
                              )}
                              {msg.messageType === 'video' && msg.mediaUrl && (
                                <video
                                  src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                  controls
                                  className="max-w-full h-auto rounded-lg mb-1"
                                />
                              )}
                              {msg.messageType === 'audio' && msg.mediaUrl && (
                                <audio
                                  src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                  controls
                                  className="w-full mb-1"
                                />
                              )}
                              <p className={`text-xs mt-1 ${isMyMessage ? 'text-green-100' : 'text-gray-500'}`}>
                                {new Date(msg.createdAt).toLocaleTimeString(localeDate(), { hour: '2-digit', minute: '2-digit' })}
                              </p>
                      </div>
                      </div>
                        );
                      })
                    )}
                    <div ref={messagesEndRefResidence} />
                    </div>
                    
                  {/* Zone de saisie améliorée professionnelle */}
                  <div className="bg-gray-100 px-4 py-3 border-t">
                    <div className="space-y-2">
                      {/* Première ligne : Sélecteur de catégorie stylisé avec icône bleue */}
                    <div className="flex gap-2">
                        <div className="relative flex-1">
                          <select
                            value={newResidencePost.category}
                            onChange={(e) => setNewResidencePost({...newResidencePost, category: e.target.value as typeof newResidencePost.category})}
                            className="w-full pl-10 pr-10 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 appearance-none cursor-pointer hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      >
                            <option value="information">{tr("Information")}</option>
                            <option value="rencontre">{tr("Rencontre")}</option>
                            <option value="deces">{tr("Décès")}</option>
                            <option value="reunion">{tr("Réunion")}</option>
                          </select>
                          {/* Icône bleue "i" à gauche */}
                          <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                            <div className="w-5 h-5 bg-blue-500 rounded flex items-center justify-center">
                              <span className="text-white text-xs font-bold">i</span>
                    </div>
                  </div>
                          {/* Flèche vers le bas à droite */}
                          <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
                            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
              </div>
                        </div>
                  </div>
                  
                      {/* Deuxième ligne : Sélecteur de média, champ de saisie et bouton d'envoi */}
                      <div className="flex flex-wrap gap-2 items-center">
                        {/* Sélecteur de média stylisé avec icône document/crayon */}
                        <div className="relative">
                        <select
                          value={newResidencePost.type}
                            onChange={(e) => {
                              setNewResidencePost({...newResidencePost, type: e.target.value as typeof newResidencePost.type, mediaFile: null});
                            }}
                            className="pl-10 pr-8 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 appearance-none cursor-pointer hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 min-w-[80px]"
                        >
                            <option value="text">📝</option>
                            <option value="image">🖼️</option>
                            <option value="video">🎥</option>
                            <option value="audio">🎵</option>
                        </select>
                          {/* Icône document/crayon à gauche */}
                          <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                      </div>
                          {/* Flèche vers le bas à droite */}
                          <div className="absolute inset-y-0 right-0 flex items-center pr-2 pointer-events-none">
                            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                          </div>
                        </div>
                        
                        {/* Zone de saisie ou sélection de fichier */}
                        <div className="flex-[1_1_5rem] min-w-0">
                          {newResidencePost.type === 'text' ? (
                            <input
                              type="text"
                          value={newResidencePost.content}
                          onChange={(e) => setNewResidencePost({...newResidencePost, content: e.target.value})}
                              onKeyPress={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  sendResidenceMessage();
                                }
                              }}
                              placeholder={tr("Tapez un message...")}
                              className="w-full px-4 py-2.5 bg-gray-100 border border-gray-300 rounded-full text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-colors"
                        />
                          ) : newResidencePost.type === 'audio' ? (
                            <div className="flex gap-2 items-center flex-1">
                              {newResidencePost.mediaFile ? (
                                <div className="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg flex-1">
                                  <span className="text-sm text-green-700 flex-1">{tr("🎙️ Audio prêt")}</span>
                                  <button type="button" onClick={() => setNewResidencePost({...newResidencePost, mediaFile: null})} className="text-red-500 hover:text-red-700 text-xs font-medium">{tr("✕ Annuler")}</button>
                                </div>
                              ) : (
                                <div className="flex-1">
                                  <AudioRecorder maxDuration={10} onAudioRecorded={(blob) => {
                                    const file = new File([blob], 'vocal.webm', { type: blob.type });
                                    setNewResidencePost({...newResidencePost, type: 'audio', mediaFile: file});
                                  }} />
                                </div>
                              )}
                            </div>
                          ) : (
                            <input
                              type="file"
                              accept={newResidencePost.type === 'image' ? 'image/*' : 'video/*'}
                              onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                if (file) {
                                  let detectedType = newResidencePost.type;
                                  if (file.type.startsWith('image/')) {
                                    detectedType = 'image';
                                  } else if (file.type.startsWith('video/')) {
                                    detectedType = 'video';
                                  } else if (file.type.startsWith('audio/')) {
                                    detectedType = 'audio';
                                  }
                                  setNewResidencePost({...newResidencePost, type: detectedType, mediaFile: file});
                                } else {
                                  setNewResidencePost({...newResidencePost, mediaFile: null});
                                }
                              }}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                            />
                          )}
                        </div>
                        
                        {/* Bouton d'envoi amélioré avec icône avion en papier */}
                        <button
                          onClick={sendResidenceMessage}
                          disabled={newResidencePost.type === 'text' ? !newResidencePost.content.trim() : !newResidencePost.mediaFile}
                          className="bg-gray-700 hover:bg-gray-800 disabled:bg-gray-400 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-full transition-colors flex items-center justify-center min-w-[50px] shadow-md hover:shadow-lg"
                        >
                          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                          </svg>
                        </button>
                                  </div>
                                </div>
                              </div>
                          </div>
                        )}
                      </div>
                      </div>
                    )}

        {activeTab !== 'residence' && (
          <div className="space-y-4">
            {/* Groups - Cachés si un groupe est sélectionné pour simplifier */}
            {!selectedGroup && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
            {filteredGroups.length > 0 ? (
                        <div className="space-y-2">
                  {filteredGroups.map((group) => (
                    <div
                      key={group.id}
                        onClick={() => handleJoinGroup(group.id)}
                      className="bg-white rounded-lg shadow-sm p-4 border border-gray-200 cursor-pointer hover:bg-gray-50 transition-colors"
                      >
                      <h4 className="font-semibold text-gray-900">{group.name}</h4>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <div className="text-6xl mb-4">{getRegionIcon(activeTab)}</div>
                <p className="text-gray-500 mb-4">{tr("Aucun Organisation dans cette région")}</p>
                  <p className="text-sm text-gray-400">{tr("Les organisations sont créées automatiquement lors de l'enregistrement des utilisateurs")}</p>
                </div>
              )}
          </div>
        )}

            {/* Interface de publication - Affichée directement sans header */}
            {selectedGroup && (
              <div className="mt-4 bg-white rounded-lg shadow-lg overflow-hidden" style={{ minHeight: '500px', maxHeight: '70vh', display: 'flex', flexDirection: 'column' }}>
                {/* Zone de messages */}
                <div className="flex-1 overflow-y-auto bg-gray-100 p-4" style={{ minHeight: '300px', maxHeight: 'calc(70vh - 200px)' }}>
                  {regionMessages.length === 0 ? (
                    <div className="text-center text-gray-500 py-8">
                      <p>{tr("Aucun message pour le moment.")}</p>
                </div>
              ) : (
                    regionMessages.map((msg) => {
                      const isMyMessage = msg.numeroH === userData?.numeroH;
                      return (
                        <div
                          key={msg.id}
                          className={`mb-4 flex ${isMyMessage ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg ${
                              isMyMessage
                                ? 'bg-green-500 text-white'
                                : 'bg-white text-gray-900'
                            }`}
                          >
                            {!isMyMessage && (
                              <p className="text-xs font-semibold mb-1 opacity-75">{msg.authorName || msg.numeroH}</p>
              )}
                            {/* Logo et nom de la catégorie */}
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-sm">{getCategoryLogo(msg.category || 'information')}</span>
                              <span className={`text-xs font-medium ${isMyMessage ? 'text-green-100' : 'text-gray-600'}`}>
                                {getCategoryName(msg.category || 'information')}
                              </span>
                            </div>
                            {msg.messageType === 'text' && msg.content && (
                              <p className="text-sm">{msg.content}</p>
                            )}
                            {msg.messageType === 'image' && msg.mediaUrl && (
                              <img
                                src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                alt={tr("Image")}
                                className="max-w-full h-auto rounded-lg mb-1"
                              />
                            )}
                            {msg.messageType === 'video' && msg.mediaUrl && (
                              <video
                                src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                controls
                                className="max-w-full h-auto rounded-lg mb-1"
                              />
                            )}
                            {msg.messageType === 'audio' && msg.mediaUrl && (
                              <audio
                                src={`${API_BASE_URL.replace('/api', '')}${msg.mediaUrl}`}
                                controls
                                className="w-full mb-1"
                              />
                            )}
                            <p className={`text-xs mt-1 ${isMyMessage ? 'text-green-100' : 'text-gray-500'}`}>
                              {new Date(msg.createdAt).toLocaleTimeString(localeDate(), { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRefRegion} />
          </div>

                {/* Zone de saisie améliorée professionnelle */}
                <div className="bg-gray-100 px-4 py-3 border-t">
                        <div className="space-y-2">
                    {/* Première ligne : Sélecteur de catégorie stylisé avec icône bleue */}
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <select
                          value={newRegionPost.category}
                          onChange={(e) => setNewRegionPost({...newRegionPost, category: e.target.value as typeof newRegionPost.category})}
                          className="w-full pl-10 pr-10 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 appearance-none cursor-pointer hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        >
                          <option value="information">{tr("Information")}</option>
                          <option value="rencontre">{tr("Rencontre")}</option>
                          <option value="deces">{tr("Décès")}</option>
                          <option value="reunion">{tr("Réunion")}</option>
                        </select>
                        {/* Icône bleue "i" à gauche */}
                        <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                          <div className="w-5 h-5 bg-blue-500 rounded flex items-center justify-center">
                            <span className="text-white text-xs font-bold">i</span>
                              </div>
                              </div>
                        {/* Flèche vers le bas à droite */}
                        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                            </div>
                        </div>
                      </div>

                    {/* Deuxième ligne : Sélecteur de média, champ de saisie et bouton d'envoi */}
                    <div className="flex flex-wrap gap-2 items-center">
                      {/* Sélecteur de média stylisé avec icône document/crayon */}
                      <div className="relative">
                        <select
                          value={newRegionPost.type}
                          onChange={(e) => {
                            setNewRegionPost({...newRegionPost, type: e.target.value as typeof newRegionPost.type, mediaFile: null});
                          }}
                          className="pl-10 pr-8 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 appearance-none cursor-pointer hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 min-w-[80px]"
                      >
                          <option value="text">📝</option>
                          <option value="image">🖼️</option>
                          <option value="video">🎥</option>
                          <option value="audio">🎵</option>
                        </select>
                        {/* Icône document/crayon à gauche */}
                        <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                          <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                    </div>
                        {/* Flèche vers le bas à droite */}
                        <div className="absolute inset-y-0 right-0 flex items-center pr-2 pointer-events-none">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                  </div>
              </div>
                      
                      {/* Zone de saisie ou sélection de fichier */}
                      <div className="flex-[1_1_5rem] min-w-0">
                        {newRegionPost.type === 'text' ? (
                          <input
                            type="text"
                            value={newRegionPost.content}
                            onChange={(e) => setNewRegionPost({...newRegionPost, content: e.target.value})}
                            onKeyPress={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                sendRegionMessage();
                              }
                            }}
                            placeholder={tr("Tapez un message...")}
                            className="w-full px-4 py-2.5 bg-gray-100 border border-gray-300 rounded-full text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500 focus:bg-white transition-colors"
                          />
                        ) : newRegionPost.type === 'audio' ? (
                          <div className="flex gap-2 items-center flex-1">
                            {newRegionPost.mediaFile ? (
                              <div className="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg flex-1">
                                <span className="text-sm text-green-700 flex-1">{tr("🎙️ Audio prêt")}</span>
                                <button type="button" onClick={() => setNewRegionPost({...newRegionPost, mediaFile: null})} className="text-red-500 hover:text-red-700 text-xs font-medium">{tr("✕ Annuler")}</button>
                              </div>
                            ) : (
                              <div className="flex-1">
                                <AudioRecorder maxDuration={10} onAudioRecorded={(blob) => {
                                  const file = new File([blob], 'vocal.webm', { type: blob.type });
                                  setNewRegionPost({...newRegionPost, type: 'audio', mediaFile: file});
                                }} />
                              </div>
                            )}
                          </div>
                        ) : (
                          <input
                            type="file"
                            accept={newRegionPost.type === 'image' ? 'image/*' : 'video/*'}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              if (file) {
                                let detectedType = newRegionPost.type;
                                if (file.type.startsWith('image/')) {
                                  detectedType = 'image';
                                } else if (file.type.startsWith('video/')) {
                                  detectedType = 'video';
                                } else if (file.type.startsWith('audio/')) {
                                  detectedType = 'audio';
                                }
                                setNewRegionPost({...newRegionPost, type: detectedType, mediaFile: file});
                              } else {
                                setNewRegionPost({...newRegionPost, mediaFile: null});
                              }
                            }}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                />
                        )}
              </div>
                      
                      {/* Bouton d'envoi amélioré avec icône avion en papier */}
              <button
                        onClick={sendRegionMessage}
                        disabled={newRegionPost.type === 'text' ? !newRegionPost.content.trim() : !newRegionPost.mediaFile}
                        className="bg-gray-700 hover:bg-gray-800 disabled:bg-gray-400 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-full transition-colors flex items-center justify-center min-w-[50px] shadow-md hover:shadow-lg"
                      >
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                        </svg>
                      </button>
                    </div>
                    </div>
            </div>
          </div>
        )}
          </div>
        )}
      </div>


      
      {/* Footer avec la carte de la Guinée */}
      <div className="bg-white mt-8 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex justify-center">
          <div className="relative" style={{ width: '400px', height: '300px' }}>
            <svg viewBox="0 0 400 300" className="w-full h-full">
              <defs>
                <linearGradient id="guineaMapFlag" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" style={{ stopColor: '#C41E3A', stopOpacity: 1 }} />
                  <stop offset="33.33%" style={{ stopColor: '#C41E3A', stopOpacity: 1 }} />
                  <stop offset="33.33%" style={{ stopColor: '#FFD700', stopOpacity: 1 }} />
                  <stop offset="66.66%" style={{ stopColor: '#FFD700', stopOpacity: 1 }} />
                  <stop offset="66.66%" style={{ stopColor: '#009639', stopOpacity: 1 }} />
                  <stop offset="100%" style={{ stopColor: '#009639', stopOpacity: 1 }} />
                </linearGradient>
              </defs>
              {/* Épinglette sur la carte */}
              <circle cx="200" cy="140" r="60" fill="url(#guineaMapFlag)" stroke="#000" strokeWidth="3"/>
              <circle cx="200" cy="140" r="30" fill="#fff"/>
              <text x="200" y="145" textAnchor="middle" fontSize="24" fill="#C41E3A" fontWeight="bold">📍</text>
              <text x="200" y="280" textAnchor="middle" fontSize="20" fill="#333" fontWeight="bold">
                {tr("Communauté Unie 🌍")}
              </text>
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}