import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour';
import PublicationsRegion from "../components/PublicationsRegion";
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AudioRecorder } from '../components/AudioRecorder';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  regionOrigine?: string;
  pays?: string;
  [key: string]: unknown;
}

interface RegionGroup {
  id: string;
  name: string;
  description: string;
  region: string;
  members: UserData[];
  posts: RegionPost[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  city?: string;
  district?: string;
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
  location?: string;
  tags?: string[];
}

interface RegionComment {
  id: string;
  author: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export default function Guinee() {
  const { tr } = useTraduction()
  const [userData, setUserData] = useState<UserData | null>(null);
  const [groups, setGroups] = useState<RegionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedGroup, setSelectedGroup] = useState<RegionGroup | null>(null);
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());

  const toggleLikePost = (postId: string) => {
    const me = userData?.numeroH || '';
    setSelectedGroup(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        posts: prev.posts.map(p => {
          if (p.id !== postId) return p;
          const already = p.likes.includes(me);
          return { ...p, likes: already ? p.likes.filter(id => id !== me) : [...p.likes, me] };
        }),
      };
    });
  };
  const [publications, setPublications] = useState(0); // relit la liste après une publication
  const [showEventForm, setShowEventForm] = useState(false);
  const [showAnnouncementForm, setShowAnnouncementForm] = useState(false);
  const navigate = useNavigate();


  const [newPost, setNewPost] = useState({
    content: '',
    type: 'text' as 'text' | 'image' | 'video' | 'audio',
    mediaFile: null as File | null,
    location: '',
    tags: ['']
  });

  const [newEvent, setNewEvent] = useState({
    title: '',
    description: '',
    date: '',
    time: '',
    location: '',
    maxParticipants: 50,
    type: 'cultural'
  });

  const [newAnnouncement, setNewAnnouncement] = useState({
    title: '',
    content: '',
    priority: 'normal',
    category: 'general'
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
      loadGroups();
    } catch {
      navigate("/login");
    }
  }, [navigate]);

  const loadGroups = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/regions/groups?region=Guinée`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success !== false) {
        setGroups(data.groups || []);
      } else {
        // Jamais d'organisations inventées affichées comme réelles : liste vide
        console.error('Erreur lors du chargement des groupes:', data.message);
        setGroups([]);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des groupes:', error);
      setGroups([]);
    } finally {
      setLoading(false);
    }
  };


  const joinGroup = async (groupId: string) => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/regions/groups/${groupId}/join`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ numeroH: userData?.numeroH })
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        alert(tr("Vous avez rejoint le Organisation !"));
        loadGroups();
      } else {
        alert(trHors(data.message || 'Erreur lors de l\'adhésion au Organisation'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de l'adhésion au Organisation"));
    }
  };

  const createPost = async () => {
    if (!selectedGroup || !newPost.content.trim()) return;
    
    try {
      const formData = new FormData();
      formData.append('content', newPost.content);
      formData.append('type', newPost.type);
      formData.append('author', userData?.numeroH || '');
      formData.append('authorName', `${userData?.prenom} ${userData?.nomFamille}`);
      formData.append('location', newPost.location);
      formData.append('tags', JSON.stringify(newPost.tags.filter(tag => tag.trim())));
      
      if (newPost.mediaFile) {
        formData.append('media', newPost.mediaFile);
      }
      
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/regions/groups/${selectedGroup.id}/posts`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        alert(tr("Publication créée avec succès !"));
        setNewPost({ content: '', type: 'text', mediaFile: null, location: '', tags: [''] });
        loadGroups();
      } else {
        alert(trHors(data.message || 'Erreur lors de la création de la publication'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la création de la publication"));
    }
  };

  const createEvent = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/regions/guinee/events`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ...newEvent,
          region: 'Guinée',
          createdBy: userData?.numeroH
        })
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        alert(tr("Événement créé avec succès !"));
        setPublications(n => n + 1);
      setShowEventForm(false);
        setNewEvent({ title: '', description: '', date: '', time: '', location: '', maxParticipants: 50, type: 'cultural' });
        loadGroups();
      } else {
        alert(trHors(data.message || 'Erreur lors de la création de l\'événement'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la création de l'événement"));
    }
  };

  const createAnnouncement = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/regions/guinee/announcements`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ...newAnnouncement,
          region: 'Guinée',
          createdBy: userData?.numeroH
        })
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        alert(tr("Annonce créée avec succès !"));
        setPublications(n => n + 1);
      setShowAnnouncementForm(false);
        setNewAnnouncement({ title: '', content: '', priority: 'normal', category: 'general' });
        loadGroups();
      } else {
        alert(trHors(data.message || 'Erreur lors de la création de l\'annonce'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la création de l'annonce"));
    }
  };

  if (loading) {
    return (
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="flex items-center justify-center h-64">
          <div className="text-lg text-gray-600">{tr("Chargement de la Guinée...")}</div>
        </div>
      </div>
    );
  }

  if (!userData) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <button
        onClick={() => window.history.back()}
        className="mb-6 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg transition-colors duration-200 flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        {tr("← Retour")}
      </button>

      <div className="bg-white rounded-xl shadow-sm border-l-4 border-l-blue-500 border border-slate-200 p-6 hover:shadow-md transition-shadow duration-200">
        <div className="flex items-center gap-4 mb-6">
          <div className="text-4xl">🌊</div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">{tr("Guinée")}</h1>
            <p className="text-gray-600">{tr("Rencontrez les habitants de votre région pour échanger par écrit, vidéo et audio")}</p>
          </div>
        </div>
        
        {/* Statistiques */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-blue-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-blue-600 mb-1">{groups.length}</div>
            <div className="text-sm text-blue-800">{tr("Groupes actifs")}</div>
          </div>
          <div className="bg-green-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-green-600 mb-1">
              {groups.reduce((total, g) => total + g.members.length, 0)}
            </div>
            <div className="text-sm text-green-800">{tr("Membres")}</div>
          </div>
          <div className="bg-purple-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-purple-600 mb-1">
              {groups.reduce((total, g) => total + g.posts.length, 0)}
            </div>
            <div className="text-sm text-purple-800">{tr("Publications")}</div>
          </div>
          <div className="bg-orange-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-orange-600 mb-1">3</div>
            <div className="text-sm text-orange-800">{tr("Villes principales")}</div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-4 mb-6 flex-wrap">
          <button
            onClick={() => setShowEventForm(true)}
            className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200 flex items-center gap-2"
          >
            {tr("📅 Organiser un Événement")}
          </button>
          <button
            onClick={() => setShowAnnouncementForm(true)}
            className="px-6 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors duration-200 flex items-center gap-2"
          >
            {tr("📢 Publier une Annonce")}
          </button>
        </div>

        {/* Les quatre régions naturelles */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {[["/basse-guinee", "Basse-Guinée", "🌊"], ["/fouta-djallon", "Fouta-Djallon", "⛰️"], ["/haute-guinee", "Haute-Guinée", "🌾"], ["/guinee-forestiere", "Guinée forestière", "🌳"]].map(([lien, nom, icone]) => (
            <button key={lien} type="button" onClick={() => navigate(lien)} className="rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm hover:shadow-md transition-shadow">
              <span className="block text-3xl" aria-hidden="true">{icone}</span>
              <span className="mt-1 block text-sm font-bold text-gray-900">{tr(nom)}</span>
            </button>
          ))}
        </div>

        <PublicationsRegion region="guinee" version={publications} />

        {/* Informations sur la région */}
        <div className="bg-gradient-to-r from-blue-50 to-blue-100 rounded-lg p-6 mb-6">
          <h3 className="text-lg font-semibold text-blue-900 mb-3">{tr("🇬🇳 À propos de la Guinée")}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-blue-800">
            <div>
              <h4 className="font-medium mb-2">{tr("Villes principales :")}</h4>
              <ul className="space-y-1">
                <li>{tr("• Conakry (capitale)")}</li>
                <li>{tr("• Kankan")}</li>
                <li>{tr("• Nzérékoré")}</li>
                <li>{tr("• Labé")}</li>
                <li>{tr("• Kindia")}</li>
              </ul>
            </div>
            <div>
              <h4 className="font-medium mb-2">{tr("Caractéristiques :")}</h4>
              <ul className="space-y-1">
                <li>{tr("• Quatre régions naturelles")}</li>
                <li>{tr("• Côte atlantique")}</li>
                <li>{tr("• Sources des fleuves Niger, Sénégal et Gambie")}</li>
                <li>{tr("• Agriculture et mines")}</li>
                <li>{tr("• Indépendance le 2 octobre 1958")}</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Formulaire d'événement */}
        {showEventForm && (
          <div className="bg-green-50 rounded-lg p-6 mb-6">
            <h3 className="text-xl font-semibold text-gray-900 mb-4">{tr("Organiser un événement")}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Titre de l'événement")}</label>
                <input
                  type="text"
                  value={newEvent.title}
                  onChange={(e) => setNewEvent({...newEvent, title: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  placeholder={tr("Ex: Festival culturel de Conakry")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type d'événement")}</label>
                <select
                  value={newEvent.type}
                  onChange={(e) => setNewEvent({...newEvent, type: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                >
                  <option value="cultural">{tr("Culturel")}</option>
                  <option value="sport">{tr("Sportif")}</option>
                  <option value="business">{tr("Business")}</option>
                  <option value="social">{tr("Social")}</option>
                  <option value="educational">{tr("Éducatif")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Date")}</label>
                <input
                  type="date"
                  value={newEvent.date}
                  onChange={(e) => setNewEvent({...newEvent, date: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Heure")}</label>
                <input
                  type="time"
                  value={newEvent.time}
                  onChange={(e) => setNewEvent({...newEvent, time: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Lieu")}</label>
                <input
                  type="text"
                  value={newEvent.location}
                  onChange={(e) => setNewEvent({...newEvent, location: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  placeholder={tr("Ex: Palais du Peuple, Conakry")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Nombre max de participants")}</label>
                <input
                  type="number"
                  value={newEvent.maxParticipants}
                  onChange={(e) => setNewEvent({...newEvent, maxParticipants: parseInt(e.target.value)})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  min="2"
                  max="1000"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Description")}</label>
                <textarea
                  value={newEvent.description}
                  onChange={(e) => setNewEvent({...newEvent, description: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  rows={3}
                  placeholder={tr("Description de l'événement...")}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 mt-4">
              <button
                onClick={createEvent}
                className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200"
              >
                {tr("📅 Créer l'Événement")}
              </button>
              <button
                onClick={() => setShowEventForm(false)}
                className="px-6 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
              >
                {tr("❌ Annuler")}
              </button>
            </div>
          </div>
        )}

        {/* Formulaire d'annonce */}
        {showAnnouncementForm && (
          <div className="bg-purple-50 rounded-lg p-6 mb-6">
            <h3 className="text-xl font-semibold text-gray-900 mb-4">{tr("Publier une annonce")}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Titre de l'annonce")}</label>
                <input
                  type="text"
                  value={newAnnouncement.title}
                  onChange={(e) => setNewAnnouncement({...newAnnouncement, title: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                  placeholder={tr("Ex: Réunion communautaire")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Catégorie")}</label>
                <select
                  value={newAnnouncement.category}
                  onChange={(e) => setNewAnnouncement({...newAnnouncement, category: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                >
                  <option value="general">{tr("Général")}</option>
                  <option value="urgent">{tr("Urgent")}</option>
                  <option value="business">{tr("Business")}</option>
                  <option value="social">{tr("Social")}</option>
                  <option value="cultural">{tr("Culturel")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Priorité")}</label>
                <select
                  value={newAnnouncement.priority}
                  onChange={(e) => setNewAnnouncement({...newAnnouncement, priority: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                >
                  <option value="low">{tr("Faible")}</option>
                  <option value="normal">{tr("Normale")}</option>
                  <option value="high">{tr("Élevée")}</option>
                  <option value="urgent">{tr("Urgente")}</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Contenu")}</label>
                <textarea
                  value={newAnnouncement.content}
                  onChange={(e) => setNewAnnouncement({...newAnnouncement, content: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                  rows={4}
                  placeholder={tr("Contenu de l'annonce...")}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 mt-4">
              <button
                onClick={createAnnouncement}
                className="px-6 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors duration-200"
              >
                {tr("📢 Publier l'Annonce")}
              </button>
              <button
                onClick={() => setShowAnnouncementForm(false)}
                className="px-6 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
              >
                {tr("❌ Annuler")}
              </button>
            </div>
          </div>
        )}

        {/* Liste des groupes */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {groups.map((group) => (
            <div key={group.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="font-semibold text-gray-900">{group.name}</h3>
                  <p className="text-sm text-gray-600">{group.region}</p>
                </div>
                <div className="text-sm text-gray-500">
                  {group.members.length}{" "}{tr("membres")}
                </div>
              </div>
              
              <p className="text-gray-700 mb-4">{group.description}</p>
              
              <div className="flex items-center gap-4 text-sm text-gray-600 mb-4">
                {group.city && (
                  <div className="flex items-center gap-1">
                    <span>🏙️</span>
                    <span>{group.city}</span>
                  </div>
                )}
                {group.district && (
                  <div className="flex items-center gap-1">
                    <span>🏘️</span>
                    <span>{group.district}</span>
                  </div>
                )}
              </div>
              
              <div className="flex gap-2">
                <button
                  onClick={() => setSelectedGroup(group)}
                  className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200 text-sm"
                >
                  {tr("💬 Discussions")}
                </button>
                {!group.members.find(m => m.numeroH === userData?.numeroH) && (
                  <button
                    onClick={() => joinGroup(group.id)}
                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200 text-sm"
                  >
                    {tr("➕ Rejoindre")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Interface de discussion */}
        {selectedGroup && (
          <div className="mt-8 bg-gray-50 rounded-lg p-6">
            <div className="flex flex-wrap justify-between items-center mb-4 gap-3">
              <h3 className="text-lg font-semibold text-gray-900">
                {tr("💬 Discussions -")}{" "}{selectedGroup.name}
              </h3>
              <button
                onClick={() => setSelectedGroup(null)}
                className="px-3 py-1 bg-gray-500 text-white rounded-lg hover:bg-gray-600 text-sm"
              >
                {tr("✕ Fermer")}
              </button>
            </div>
            
            {/* Formulaire de publication */}
            <div className="bg-white rounded-lg p-4 mb-4">
              <h4 className="font-medium text-gray-900 mb-3">{tr("Publier quelque chose")}</h4>
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type de contenu")}</label>
                  <select
                    value={newPost.type}
                    onChange={(e) => setNewPost({...newPost, type: e.target.value as typeof newPost.type})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="text">{tr("📝 Texte")}</option>
                    <option value="image">{tr("🖼️ Image")}</option>
                    <option value="video">{tr("🎥 Vidéo")}</option>
                    <option value="audio">{tr("🎵 Audio")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Contenu")}</label>
                  <textarea
                    value={newPost.content}
                    onChange={(e) => setNewPost({...newPost, content: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    rows={3}
                    placeholder={tr("Partagez vos idées...")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Localisation (optionnel)")}</label>
                  <input
                    type="text"
                    value={newPost.location}
                    onChange={(e) => setNewPost({...newPost, location: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder={tr("Ex: Conakry, Kindia...")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Tags (séparés par des virgules)")}</label>
                  <input
                    type="text"
                    value={newPost.tags.join(', ')}
                    onChange={(e) => setNewPost({...newPost, tags: e.target.value.split(',').map(tag => tag.trim()).filter(tag => tag)})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder={tr("culture, tradition, événement...")}
                  />
                </div>
                {newPost.type === 'audio' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Message vocal")}</label>
                    {newPost.mediaFile ? (
                      <div className="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg">
                        <span className="text-sm text-green-700 flex-1">{tr("🎙️ Audio prêt")}</span>
                        <button type="button" onClick={() => setNewPost({...newPost, mediaFile: null})} className="text-red-500 hover:text-red-700 text-xs font-medium">{tr("✕ Annuler")}</button>
                      </div>
                    ) : (
                      <AudioRecorder maxDuration={10} onAudioRecorded={(blob) => {
                        const file = new File([blob], 'vocal.webm', { type: blob.type });
                        setNewPost({...newPost, mediaFile: file});
                      }} />
                    )}
                  </div>
                )}
                {newPost.type !== 'text' && newPost.type !== 'audio' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Fichier média")}</label>
                    <input
                      type="file"
                      accept={newPost.type === 'image' ? 'image/*' : 'video/*'}
                      onChange={(e) => setNewPost({...newPost, mediaFile: e.target.files?.[0] || null})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                )}
                <button
                  onClick={createPost}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200"
                >
                  {tr("📤 Publier")}
                </button>
              </div>
            </div>
            
            {/* Liste des publications */}
            <div className="space-y-4">
              {selectedGroup.posts.map((post) => (
                <div key={post.id} className="bg-white rounded-lg p-4">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h5 className="font-medium text-gray-900">{post.authorName}</h5>
                      <p className="text-sm text-gray-500">{new Date(post.createdAt).toLocaleString()}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => toggleLikePost(post.id)}
                        className={`p-1 ${post.likes.includes(userData?.numeroH || '') ? 'text-red-500' : 'text-gray-400 hover:text-red-500'}`}
                      >
                        {post.likes.includes(userData?.numeroH || '') ? '❤️' : '🤍'} {post.likes.length}
                      </button>
                      <button
                        onClick={() => setExpandedComments(prev => {
                          const next = new Set(prev);
                          if (next.has(post.id)) next.delete(post.id); else next.add(post.id);
                          return next;
                        })}
                        className="p-1 text-gray-400 hover:text-blue-500"
                      >
                        💬 {post.comments.length}
                      </button>
                    </div>
                  </div>

                  <p className="text-gray-700 mb-3">{post.content}</p>
                  {expandedComments.has(post.id) && post.comments.length > 0 && (
                    <div className="mb-3 space-y-2">
                      {post.comments.map(c => (
                        <div key={c.id} className="bg-gray-50 rounded-lg px-3 py-2">
                          <p className="text-xs font-semibold text-gray-800">{c.authorName}</p>
                          <p className="text-sm text-gray-700">{c.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {post.location && (
                    <div className="mb-3">
                      <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                        📍 {post.location}
                      </span>
                    </div>
                  )}
                  
                  {post.tags && post.tags.length > 0 && (
                    <div className="mb-3">
                      <div className="flex flex-wrap gap-1">
                        {post.tags.map((tag, index) => (
                          <span key={index} className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {post.mediaUrl && (
                    <div className="mb-3">
                      {post.type === 'image' && (
                        <img src={post.mediaUrl} alt={tr("Média")} className="max-w-full h-auto rounded-lg" />
                      )}
                      {post.type === 'video' && (
                        <video src={post.mediaUrl} controls className="max-w-full h-auto rounded-lg" />
                      )}
                      {post.type === 'audio' && (
                        <audio src={post.mediaUrl} controls className="w-full" />
                      )}
                    </div>
                  )}
                  
                  {/* Commentaires */}
                  {post.comments.length > 0 && (
                    <div className="border-t pt-3 mt-3">
                      <h6 className="font-medium text-gray-900 mb-2">{tr("Commentaires")}</h6>
                      {post.comments.map((comment) => (
                        <div key={comment.id} className="bg-gray-50 rounded-lg p-3 mb-2">
                          <div className="flex justify-between items-start">
                            <div>
                              <h6 className="font-medium text-gray-900 text-sm">{comment.authorName}</h6>
                              <p className="text-gray-700 text-sm">{comment.content}</p>
                            </div>
                            <span className="text-xs text-gray-500">{new Date(comment.createdAt).toLocaleString()}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              
              {selectedGroup.posts.length === 0 && (
                <div className="text-center text-gray-500 py-8">
                  <p>{tr("Aucune publication pour le moment.")}</p>
                  <p>{tr("Soyez le premier à partager quelque chose !")}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
