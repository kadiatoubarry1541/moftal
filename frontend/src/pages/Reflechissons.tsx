import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import ErreurChargement from "../components/ErreurChargement";

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  religion?: string;
  [key: string]: unknown;
}

interface ReflectionContent {
  id: string;
  title: string;
  description: string;
  type: 'video' | 'audio' | 'message';
  /** Texte d'un message, ou adresse d'une vidéo / d'un audio */
  content: { text?: string; videoUrl?: string; audioUrl?: string; transcript?: string };
  religion: string;
  category: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  duration?: number;
  views?: number;
  likes?: number;
  aime?: boolean;
  sauvegarde?: boolean;
  tags?: string[];
}

/** Lit la vidéo ou l'audio dans Moftal ; un fichier illisible est dit clairement. */
function LecteurMedia({ genre, adresse }: { genre: 'video' | 'audio'; adresse?: string }) {
  const { tr } = useTraduction()
  const [illisible, setIllisible] = useState(false);
  if (illisible || !/^(https?:\/\/|\/)/i.test(adresse || '')) {
    return (
      <p className="mb-6 bg-gray-100 rounded-lg p-6 text-center text-gray-600">
        {genre === 'video' ? tr("Cette vidéo ne peut pas être lue.") : tr("Cet audio ne peut pas être lu.")}
      </p>
    );
  }
  return (
    <div className="mb-6">
      {genre === 'video'
        ? <video controls playsInline preload="metadata" src={adresse} onError={() => setIllisible(true)} className="w-full max-h-[60vh] rounded-lg bg-black" />
        : <audio controls preload="metadata" src={adresse} onError={() => setIllisible(true)} className="w-full" />}
    </div>
  );
}

export default function Reflechissons() {
  const { tr } = useTraduction()
  // Le serveur n'a pas répondu : on l'affiche (jamais de fausses données)
  const [erreurChargement, setErreurChargement] = useState(false);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [reflections, setReflections] = useState<ReflectionContent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedReflection, setSelectedReflection] = useState<ReflectionContent | null>(null);

  // Le choix est affiché tout de suite, puis remis comme avant si le serveur ne l'a pas gardé
  const reagir = async (id: string, genre: 'like' | 'sauvegarde') => {
    const champ = genre === 'like' ? 'aime' as const : 'sauvegarde' as const;
    const actif = !reflections.find(r => r.id === id)?.[champ];
    const appliquer = (oui: boolean) => setReflections(liste => liste.map(r => r.id !== id ? r : {
      ...r, [champ]: oui,
      ...(genre === 'like' ? { likes: Math.max(0, (r.likes || 0) + (oui ? 1 : -1)) } : {}),
    }));
    appliquer(actif);
    try {
      const reponse = await fetch(`${API_BASE}/api/faith/reflections/${id}/${genre}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${localStorage.getItem("token")}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ actif })
      });
      if (!reponse.ok) throw new Error();
    } catch {
      appliquer(!actif);
      alert(tr("Votre choix n'a pas été enregistré. Vérifiez votre connexion et réessayez."));
    }
  };
  const likedReflections = new Set(reflections.filter(r => r.aime).map(r => r.id));
  const savedReflections = new Set(reflections.filter(r => r.sauvegarde).map(r => r.id));
  const toggleLikeReflection = (id: string) => reagir(id, 'like');
  const toggleSaveReflection = (id: string) => reagir(id, 'sauvegarde');

  const shareReflection = async (reflection: ReflectionContent) => {
    const url = `${window.location.origin}/reflechissons?id=${reflection.id}`;
    if (navigator.share) {
      try { await navigator.share({ title: reflection.title, text: reflection.description, url }); } catch { /* annulé */ }
    } else {
      try { await navigator.clipboard.writeText(url); alert(tr("Lien copié !")); } catch { alert(url); }
    }
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterReligion, setFilterReligion] = useState('all');
  const navigate = useNavigate();

  const [newReflection, setNewReflection] = useState({
    title: '',
    description: '',
    type: 'message' as 'video' | 'audio' | 'message',
    content: '',
    category: 'reflexion',
    tags: ['']
  });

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
      loadReflections();
    } catch {
      navigate("/login");
    }
  }, [navigate]);

  const loadReflections = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/faith/reflections`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        const liste: ReflectionContent[] = data.reflections || [];
        setReflections(liste);
        // Lien partagé (/reflechissons?id=…) : ouvre directement cette réflexion
        const partagee = new URLSearchParams(window.location.search).get('id');
        if (partagee) setSelectedReflection(liste.find(r => String(r.id) === partagee) || null);
      } else {
        setReflections([]); setErreurChargement(true);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des réflexions:', error);
      setReflections([]); setErreurChargement(true);
    } finally {
      setLoading(false);
    }
  };


  const createReflection = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/faith/reflections`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ...newReflection,
          religion: userData?.religion || 'Islam',
          createdBy: userData?.numeroH
        })
      });
      
      if (response.ok) {
        alert(tr("Réflexion créée avec succès !"));
        setShowCreateForm(false);
        setNewReflection({ title: '', description: '', type: 'message', content: '', category: 'reflexion', tags: [''] });
        loadReflections();
      } else {
        const d = await response.json().catch(() => ({}));
        alert(trHors(d.message || 'Erreur lors de la création de la réflexion'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la création de la réflexion"));
    }
  };

  const filteredReflections = reflections.filter(reflection => {
    const matchesSearch = reflection.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         reflection.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         reflection.tags?.some(tag => tag.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesType = filterType === 'all' || reflection.type === filterType;
    const matchesCategory = filterCategory === 'all' || reflection.category === filterCategory;
    const matchesReligion = filterReligion === 'all' || reflection.religion === filterReligion;
    
    return matchesSearch && matchesType && matchesCategory && matchesReligion;
  });

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'video': return '🎥';
      case 'audio': return '🎵';
      case 'message': return '📝';
      default: return '📄';
    }
  };

  const getCategoryColor = (category: string) => {
    switch (category) {
      case 'priere': return 'bg-blue-100 text-blue-800';
      case 'verset': return 'bg-green-100 text-green-800';
      case 'reflexion': return 'bg-purple-100 text-purple-800';
      case 'psaume': return 'bg-yellow-100 text-yellow-800';
      case 'enseignement': return 'bg-red-100 text-red-800';
      case 'meditation': return 'bg-indigo-100 text-indigo-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getAllCategories = () => {
    const categories = new Set<string>();
    reflections.forEach(reflection => categories.add(reflection.category));
    return Array.from(categories);
  };

  const getAllReligions = () => {
    const religions = new Set<string>();
    reflections.forEach(reflection => religions.add(reflection.religion));
    return Array.from(religions);
  };

  if (loading) {
    return (
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="flex items-center justify-center h-64">
          <div className="text-lg text-gray-600">{tr("Chargement des réflexions...")}</div>
        </div>
      </div>
    );
  }

  if (!userData) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <ErreurChargement visible={erreurChargement} onRetry={() => { setErreurChargement(false); loadReflections(); }} />
      <button
        onClick={() => window.history.back()}
        className="mb-6 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg transition-colors duration-200 flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        {tr("← Retour")}
      </button>

      <div className="bg-white rounded-xl shadow-sm border-l-4 border-l-indigo-500 border border-slate-200 p-6 hover:shadow-md transition-shadow duration-200">
        <div className="flex items-center gap-4 mb-6">
          <div className="text-4xl">🤔</div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">{tr("Réfléchissons")}</h1>
            <p className="text-gray-600">{tr("Vidéos, audio et messages spirituels pour nourrir votre foi")}</p>
          </div>
        </div>
        
        {/* Statistiques */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-indigo-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-indigo-600 mb-1">{reflections.length}</div>
            <div className="text-sm text-indigo-800">{tr("Réflexions disponibles")}</div>
          </div>
          <div className="bg-blue-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-blue-600 mb-1">
              {reflections.filter(r => r.type === 'video').length}
            </div>
            <div className="text-sm text-blue-800">{tr("Vidéos")}</div>
          </div>
          <div className="bg-green-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-green-600 mb-1">
              {reflections.filter(r => r.type === 'audio').length}
            </div>
            <div className="text-sm text-green-800">{tr("Audio")}</div>
          </div>
          <div className="bg-purple-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-purple-600 mb-1">
              {reflections.filter(r => r.type === 'message').length}
            </div>
            <div className="text-sm text-purple-800">{tr("Messages")}</div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-4 mb-6">
          <button
            onClick={() => setShowCreateForm(true)}
            className="px-6 py-3 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200 flex items-center gap-2"
          >
            {tr("➕ Créer une Réflexion")}
          </button>
        </div>

        {/* Filtres et recherche */}
        <div className="bg-gray-50 rounded-lg p-6 mb-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">{tr("Rechercher des réflexions")}</h3>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Recherche")}</label>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder={tr("Titre, description, tags...")}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type")}</label>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              >
                <option value="all">{tr("Tous les types")}</option>
                <option value="video">{tr("🎥 Vidéo")}</option>
                <option value="audio">{tr("🎵 Audio")}</option>
                <option value="message">{tr("📝 Message")}</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Catégorie")}</label>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              >
                <option value="all">{tr("Toutes les catégories")}</option>
                {getAllCategories().map(category => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Religion")}</label>
              <select
                value={filterReligion}
                onChange={(e) => setFilterReligion(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              >
                <option value="all">{tr("Toutes les religions")}</option>
                {getAllReligions().map(religion => (
                  <option key={religion} value={religion}>{religion}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                onClick={() => {
                  setSearchTerm('');
                  setFilterType('all');
                  setFilterCategory('all');
                  setFilterReligion('all');
                }}
                className="w-full px-4 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
              >
                {tr("🔄 Réinitialiser")}
              </button>
            </div>
          </div>
        </div>

        {/* Liste des réflexions */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredReflections.map((reflection) => (
            <div key={reflection.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="font-semibold text-gray-900">{reflection.title}</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-lg">{getTypeIcon(reflection.type)}</span>
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${getCategoryColor(reflection.category)}`}>
                      {reflection.category}
                    </span>
                  </div>
                </div>
                <div className="text-sm text-gray-500">
                  {reflection.religion}
                </div>
              </div>
              
              <p className="text-gray-700 mb-4 text-sm">{reflection.description}</p>
              
              {/* Tags */}
              {reflection.tags && reflection.tags.length > 0 && (
                <div className="mb-4">
                  <div className="flex flex-wrap gap-1">
                    {reflection.tags.slice(0, 3).map((tag, index) => (
                      <span key={index} className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                        #{tag}
                      </span>
                    ))}
                    {reflection.tags.length > 3 && (
                      <span className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                        +{reflection.tags.length - 3}
                      </span>
                    )}
                  </div>
                </div>
              )}
              
              {/* Statistiques */}
              <div className="flex items-center gap-4 text-sm text-gray-600 mb-4">
                {!!reflection.views && (
                  <div className="flex items-center gap-1">
                    <span>👁️</span>
                    <span>{reflection.views}</span>
                  </div>
                )}
                {!!reflection.likes && (
                  <div className="flex items-center gap-1">
                    <span>❤️</span>
                    <span>{reflection.likes}</span>
                  </div>
                )}
                {reflection.duration && (
                  <div className="flex items-center gap-1">
                    <span>⏱️</span>
                    <span>{reflection.duration}{tr("min")}</span>
                  </div>
                )}
              </div>
              
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setSelectedReflection(reflection)}
                  className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200 text-sm"
                >
                  {reflection.type === 'video' && '▶️ Regarder'}
                  {reflection.type === 'audio' && '🎵 Écouter'}
                  {reflection.type === 'message' && '📖 Lire'}
                </button>
                <button
                  onClick={() => toggleLikeReflection(reflection.id)}
                  className={`px-4 py-2 rounded-lg transition-colors duration-200 text-sm text-white ${likedReflections.has(reflection.id) ? 'bg-pink-600 hover:bg-pink-700' : 'bg-gray-500 hover:bg-gray-600'}`}
                >
                  {likedReflections.has(reflection.id) ? '❤️' : '🤍'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {filteredReflections.length === 0 && (
          <div className="text-center text-gray-500 py-12">
            <div className="text-6xl mb-4">🔍</div>
            <h3 className="text-xl font-semibold mb-2">{tr("Aucune réflexion trouvée")}</h3>
            <p>{tr("Essayez de modifier vos critères de recherche")}</p>
          </div>
        )}

        {/* Formulaire de création */}
        {showCreateForm && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-lg p-6 max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">{tr("Créer une réflexion spirituelle")}</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Titre *")}</label>
                  <input
                    type="text"
                    value={newReflection.title}
                    onChange={(e) => setNewReflection({...newReflection, title: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder={tr("Titre de votre réflexion")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type *")}</label>
                  <select
                    value={newReflection.type}
                    onChange={(e) => setNewReflection({...newReflection, type: e.target.value as typeof newReflection.type})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  >
                    <option value="message">{tr("📝 Message")}</option>
                    <option value="video">{tr("🎥 Vidéo")}</option>
                    <option value="audio">{tr("🎵 Audio")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Catégorie")}</label>
                  <select
                    value={newReflection.category}
                    onChange={(e) => setNewReflection({...newReflection, category: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  >
                    <option value="reflexion">{tr("Réflexion")}</option>
                    <option value="priere">{tr("Prière")}</option>
                    <option value="verset">{tr("Verset")}</option>
                    <option value="meditation">{tr("Méditation")}</option>
                    <option value="enseignement">{tr("Enseignement")}</option>
                    <option value="psaume">{tr("Psaume")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Description *")}</label>
                  <textarea
                    value={newReflection.description}
                    onChange={(e) => setNewReflection({...newReflection, description: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    rows={3}
                    placeholder={tr("Description de votre réflexion...")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Contenu *")}</label>
                  <textarea
                    value={newReflection.content}
                    onChange={(e) => setNewReflection({...newReflection, content: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    rows={4}
                    placeholder={tr("Votre message spirituel...")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Tags (séparés par des virgules)")}</label>
                  <input
                    type="text"
                    value={newReflection.tags.join(', ')}
                    onChange={(e) => setNewReflection({...newReflection, tags: e.target.value.split(',').map(tag => tag.trim()).filter(tag => tag)})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder={tr("spiritualité, paix, guidance")}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 mt-6">
                <button
                  onClick={createReflection}
                  className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200"
                >
                  {tr("✅ Créer")}
                </button>
                <button
                  onClick={() => setShowCreateForm(false)}
                  className="px-4 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
                >
                  {tr("❌ Annuler")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Lecteur de contenu */}
        {selectedReflection && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-lg p-6 max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
              <div className="flex flex-wrap justify-between items-center mb-4 gap-3">
                <h3 className="text-xl font-semibold text-gray-900">{selectedReflection.title}</h3>
                <button
                  onClick={() => setSelectedReflection(null)}
                  className="px-3 py-1 bg-gray-500 text-white rounded-lg hover:bg-gray-600 text-sm"
                >
                  {tr("✕ Fermer")}
                </button>
              </div>
              
              <div className="mb-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg">{getTypeIcon(selectedReflection.type)}</span>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${getCategoryColor(selectedReflection.category)}`}>
                    {selectedReflection.category}
                  </span>
                  <span className="text-sm text-gray-600">{selectedReflection.religion}</span>
                </div>
                <p className="text-gray-700">{selectedReflection.description}</p>
              </div>
              
              {/* Contenu selon le type */}
              {selectedReflection.type === 'video' && (
                <LecteurMedia key={selectedReflection.id} genre="video" adresse={selectedReflection.content.videoUrl} />
              )}
              
              {selectedReflection.type === 'audio' && (
                <LecteurMedia key={selectedReflection.id} genre="audio" adresse={selectedReflection.content.audioUrl} />
              )}
              
              {selectedReflection.type === 'message' && (
                <div className="mb-6">
                  <div className="bg-gray-50 rounded-lg p-6">
                    <h4 className="font-medium text-gray-900 mb-3">{tr("Message spirituel")}</h4>
                    <p className="text-gray-700 leading-relaxed whitespace-pre-line">{selectedReflection.content.text}</p>
                  </div>
                </div>
              )}
              
              {/* Tags */}
              {selectedReflection.tags && selectedReflection.tags.length > 0 && (
                <div className="mb-6">
                  <h4 className="font-medium text-gray-900 mb-2">{tr("Tags")}</h4>
                  <div className="flex flex-wrap gap-2">
                    {selectedReflection.tags.map((tag, index) => (
                      <span key={index} className="px-3 py-1 bg-indigo-100 text-indigo-800 rounded-full text-sm">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Actions */}
              <div className="flex flex-wrap gap-4">
                <button
                  onClick={() => toggleLikeReflection(selectedReflection.id)}
                  className={`px-6 py-2 text-white rounded-lg transition-colors duration-200 ${likedReflections.has(selectedReflection.id) ? 'bg-pink-600 hover:bg-pink-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}
                >
                  {likedReflections.has(selectedReflection.id) ? tr("❤️ Aimé") : tr("🤍 J'aime")}
                </button>
                <button
                  onClick={() => shareReflection(selectedReflection)}
                  className="px-6 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
                >
                  {tr("📤 Partager")}
                </button>
                <button
                  onClick={() => toggleSaveReflection(selectedReflection.id)}
                  className={`px-6 py-2 text-white rounded-lg transition-colors duration-200 ${savedReflections.has(selectedReflection.id) ? 'bg-green-700' : 'bg-green-500 hover:bg-green-600'}`}
                >
                  {savedReflections.has(selectedReflection.id) ? tr("✅ Sauvegardé") : tr("💾 Sauvegarder")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
