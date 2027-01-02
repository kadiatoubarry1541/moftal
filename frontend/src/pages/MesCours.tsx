import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour';
import { useState, useEffect } from 'react';
import LectureCours, { type ContenuCours } from "../components/LectureCours";
import { imprimerCertificat, type Certificat } from "../utils/certificat";
import { useNavigate } from 'react-router-dom';
import ErreurChargement from "../components/ErreurChargement";

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  [key: string]: unknown;
}

interface Course {
  id: string;
  title: string;
  description: string;
  type: string;
  content?: ContenuCours;
  created_at?: string;
}

interface CoursePermission {
  id: string;
  numeroH: string;
  courseType: string;
  isActive: boolean;
  expiresAt?: string;
}

export default function MesCours() {
  const { tr } = useTraduction()
  // Le serveur n'a pas répondu : on l'affiche (jamais de fausses données)
  const [erreurChargement, setErreurChargement] = useState(false);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [activeTab, setActiveTab] = useState<'cours' | 'audio' | 'video' | 'ecrit' | 'bibliotheque' | 'publier' | 'progres' | 'certificats'>('cours');
  const [courses, setCourses] = useState<Course[]>([]);
  const audioCourses = courses.filter(c => c.type === 'audio');
  const videoCourses = courses.filter(c => c.type === 'video');
  const ecritCourses = courses.filter(c => ['written', 'library', 'test'].includes(c.type));
  const [progres, setProgres] = useState<{ id: string; courseTitle: string; progress: number }[]>([]);
  const [certificates, setCertificates] = useState<Certificat[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [coursePermissions, setCoursePermissions] = useState<CoursePermission[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showPermissionForm, setShowPermissionForm] = useState(false);
  const [newCourse, setNewCourse] = useState({
    title: '',
    description: '',
    type: 'audio' as 'audio' | 'video' | 'written' | 'library' | 'exercise',
    duration: '',
    level: 'débutant',
    category: '',
    texte: '',
    mediaFile: null as File | null
  });
  const [newPermission, setNewPermission] = useState({
    numeroH: '',
    courseType: 'audio' as 'audio' | 'video' | 'written' | 'library' | 'exercise',
    expiresAt: '',
    notes: ''
  });
  const navigate = useNavigate();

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
      checkAdminStatus(user);
      loadData();
      loadPermissions();
    } catch {
      navigate("/login");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  const checkAdminStatus = (user: UserData) => {
    const isAdminUser = user.role === 'admin' || user.role === 'super-admin';
    setIsAdmin(isAdminUser);
  };

  const loadPermissions = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/my-course-permissions`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setCoursePermissions(data.permissions || []);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des permissions:', error);
    }
  };


  const loadData = async () => {
    try {
      setLoading(true);
      await Promise.all([
        loadCourses(),
        loadProgres(),
        loadCertificates()
      ]);
    } catch (error) {
      console.error('Erreur lors du chargement des données:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadCourses = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/my-courses`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setCourses(data.courses || []);
      } else {
        setCourses([]); setErreurChargement(true);
      }
    } catch (error) {
      console.error('Erreur:', error);
      setCourses([]); setErreurChargement(true);
    }
  };

  const loadProgres = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/education/my-progress`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem("token")}` }
      });
      if (response.ok) setProgres((await response.json()).progress || []);
    } catch (error) {
      console.error('Erreur:', error);
    }
  };

  const loadCertificates = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/my-certificates`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setCertificates(data.certificates || []);
      } else {
        setCertificates([]);
      }
    } catch (error) {
      console.error('Erreur:', error);
      setCertificates([]);
    }
  };



  const createCourse = async () => {
    try {
      const formData = new FormData();
      formData.append('title', newCourse.title);
      formData.append('description', newCourse.description);
      formData.append('type', newCourse.type);
      formData.append('duration', newCourse.duration);
      formData.append('level', newCourse.level);
      formData.append('category', newCourse.category);
      
      if (newCourse.texte.trim()) formData.append('content', newCourse.texte.trim());
      
      if (newCourse.mediaFile) {
        formData.append('media', newCourse.mediaFile);
      }
      
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/courses`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      
      if (response.ok) {
        alert(tr("Cours créé avec succès !"));
        setShowCreateForm(false);
        setNewCourse({
          title: '',
          description: '',
          type: 'audio',
          duration: '',
          level: 'débutant',
          category: '',
          texte: '',
          mediaFile: null
        });
        loadData();
      } else {
        const data = await response.json();
        alert(trHors(data.message || 'Erreur lors de la création du cours'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la création du cours"));
    }
  };

  /** Publication de contenu par tout utilisateur connecté (onglet Publier) */
  const publishContent = async () => {
    if (!newCourse.title?.trim()) {
      alert(tr("Veuillez saisir un titre."));
      return;
    }
    try {
      const formData = new FormData();
      formData.append('title', newCourse.title.trim());
      formData.append('description', newCourse.description || '');
      formData.append('type', newCourse.type === 'exercise' ? 'test' : newCourse.type);
      formData.append('duration', newCourse.duration || '');
      formData.append('level', newCourse.level || 'débutant');
      formData.append('category', newCourse.category || '');
      if (newCourse.texte.trim()) formData.append('content', newCourse.texte.trim());
      if (newCourse.mediaFile) {
        formData.append('media', newCourse.mediaFile);
      }
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/courses/publish`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      if (response.ok) {
        alert(tr("Contenu publié avec succès !"));
        setNewCourse({
          title: '',
          description: '',
          type: 'audio',
          duration: '',
          level: 'débutant',
          category: '',
          texte: '',
          mediaFile: null
        });
        loadData();
      } else {
        const data = await response.json();
        alert(trHors(data.message || 'Erreur lors de la publication'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de la publication du contenu"));
    }
  };

  const grantPermission = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/education/course-permissions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          numeroH: newPermission.numeroH,
          courseType: newPermission.courseType,
          expiresAt: newPermission.expiresAt || null,
          notes: newPermission.notes
        })
      });
      
      if (response.ok) {
        alert(tr("Permission accordée avec succès !"));
        setShowPermissionForm(false);
        setNewPermission({
          numeroH: '',
          courseType: 'audio',
          expiresAt: '',
          notes: ''
        });
      } else {
        const data = await response.json();
        alert(trHors(data.message || 'Erreur lors de l\'octroi de permission'));
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert(tr("Erreur lors de l'octroi de permission"));
    }
  };

  if (loading) {
    return (
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="flex items-center justify-center h-64">
          <div className="text-lg text-gray-600">{tr("Chargement de vos cours...")}</div>
        </div>
      </div>
    );
  }

  if (!userData) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <ErreurChargement visible={erreurChargement} onRetry={() => { setErreurChargement(false); loadCourses(); }} />
      <button
        onClick={() => navigate('/compte')}
        className="mb-6 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-lg transition-colors duration-200 flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        {tr("← Retour")}
      </button>

      <div className="bg-white rounded-xl shadow-sm border-l-4 border-l-blue-500 border border-slate-200 p-6 hover:shadow-md transition-shadow duration-200">
        <div className="flex items-center gap-4 mb-6">
          <div className="text-4xl">📚</div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">{tr("Mes Cours")}</h1>
            <p className="text-gray-600">{tr("Continuez votre apprentissage")}</p>
          </div>
        </div>

        {/* Statistiques */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className="bg-blue-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-blue-600 mb-1">{courses.length}</div>
            <div className="text-sm text-blue-800">{tr("Cours disponibles")}</div>
          </div>
          <div className="bg-green-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-green-600 mb-1">
              {progres.filter(p => p.progress >= 100).length}
            </div>
            <div className="text-sm text-green-800">{tr("Formations terminées")}</div>
          </div>
          <div className="bg-orange-50 rounded-lg p-4 text-center">
            <div className="text-2xl font-bold text-orange-600 mb-1">{certificates.length}</div>
            <div className="text-sm text-orange-800">{tr("Certificats obtenus")}</div>
          </div>
        </div>

        {/* Actions pour admin et professeurs autorisés */}
        {(isAdmin || coursePermissions.length > 0) && (
          <div className="mb-6 flex gap-4 flex-wrap">
            <button
              onClick={() => setShowCreateForm(true)}
              className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200 flex items-center gap-2"
            >
              {tr("➕ Créer un cours")}
            </button>
            {isAdmin && (
              <button
                onClick={() => setShowPermissionForm(true)}
                className="px-6 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors duration-200 flex items-center gap-2"
              >
                {tr("🔐 Accorder une permission")}
              </button>
            )}
          </div>
        )}

        {/* Navigation par onglets */}
        <div className="mb-6 border-b border-gray-200">
          <div className="flex gap-2 overflow-x-auto">
            {[
              { id: 'cours', label: '📚 Tous mes cours', emoji: '📚' },
              { id: 'audio', label: '🎧 Audio', emoji: '🎧' },
              { id: 'video', label: '🎥 Vidéo', emoji: '🎥' },
              { id: 'ecrit', label: '📝 Écrit', emoji: '📝' },
              { id: 'bibliotheque', label: '📖 Bibliothèque', emoji: '📖' },
              ...(isAdmin || coursePermissions.length > 0 ? [{ id: 'publier', label: '➕ Publier', emoji: '➕' }] : []),
              { id: 'progres', label: '📊 Progrès', emoji: '📊' },
              { id: 'certificats', label: '🏅 Certificats', emoji: '🏅' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id as typeof activeTab);
                  if (tab.id === 'certificats') loadCertificates();
                  if (tab.id === 'publier') setShowCreateForm(false);
                }}
                className={`px-4 py-2 rounded-t-lg font-medium transition-colors duration-200 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {tr(tab.label)}
              </button>
            ))}
          </div>
        </div>

        {/* Contenu selon l'onglet */}
        {activeTab === 'cours' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses.map((course) => (
              <div key={course.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-2xl">
                    {course.type === 'audio' ? '🎧' : course.type === 'video' ? '🎥' : '📝'}
                  </span>
                  <h3 className="font-semibold text-gray-900">{course.title}</h3>
                </div>
                <p className="text-gray-600 text-sm mb-4">{course.description}</p>
                <button
                  onClick={() => setSelectedCourse(course)}
                  className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200"
                >
                  {tr("▶️ Voir le cours")}
                </button>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {audioCourses.map((course) => (
              <div key={course.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
                <div className="text-3xl mb-3">🎧</div>
                <h3 className="font-semibold text-gray-900 mb-2">{course.title}</h3>
                <p className="text-gray-600 text-sm mb-4">{course.description}</p>
                <button
                  onClick={() => setSelectedCourse(course)}
                  className="w-full px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200"
                >
                  {tr("▶️ Écouter")}
                </button>
              </div>
            ))}
            {audioCourses.length === 0 && (
              <div className="text-center text-gray-500 py-12">
                <p>{tr("Aucun cours audio disponible.")}</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'video' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {videoCourses.map((course) => (
              <div key={course.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
                <div className="text-3xl mb-3">🎥</div>
                <h3 className="font-semibold text-gray-900 mb-2">{course.title}</h3>
                <p className="text-gray-600 text-sm mb-4">{course.description}</p>
                <button
                  onClick={() => setSelectedCourse(course)}
                  className="w-full px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors duration-200"
                >
                  {tr("▶️ Regarder")}
                </button>
              </div>
            ))}
            {videoCourses.length === 0 && (
              <div className="text-center text-gray-500 py-12">
                <p>{tr("Aucun cours vidéo disponible.")}</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'ecrit' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ecritCourses.map((course) => (
              <div key={course.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-200 border border-gray-200">
                <div className="text-3xl mb-3">📝</div>
                <h3 className="font-semibold text-gray-900 mb-2">{course.title}</h3>
                <p className="text-gray-600 text-sm mb-4">{course.description}</p>
                <button
                  onClick={() => setSelectedCourse(course)}
                  className="w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors duration-200"
                >
                  {tr("📖 Lire")}
                </button>
              </div>
            ))}
            {ecritCourses.length === 0 && (
              <div className="text-center text-gray-500 py-12">
                <p>{tr("Aucun cours écrit disponible.")}</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'bibliotheque' && (
          // La bibliothèque de Moftal (livres) se trouve dans Inspir
          <div className="text-center py-12 bg-white rounded-lg shadow-md border border-gray-200">
            <div className="text-6xl mb-4">📚</div>
            <p className="text-gray-700 mb-4">{tr("Les livres de Moftal sont dans la Bibliothèque Inspir.")}</p>
            <button
              onClick={() => navigate('/famille/inspir')}
              className="px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200"
            >
              {tr("📖 Ouvrir la bibliothèque")}
            </button>
          </div>
        )}

        {activeTab === 'publier' && (
          <div className="bg-gray-50 rounded-lg p-6 border border-gray-200">
            {!(isAdmin || coursePermissions.length > 0) ? (
              <div className="text-center py-8 text-gray-600">
                <p className="text-lg font-medium mb-2">{tr("🔒 Accès réservé")}</p>
                <p>{tr("Seuls les professeurs et les administrateurs peuvent publier du contenu ici.")}</p>
              </div>
            ) : (
              <>
            <h3 className="text-xl font-semibold text-gray-900 mb-4">{tr("➕ Publier un cours, une vidéo, un audio ou un exercice")}</h3>
            <p className="text-gray-600 mb-6">{tr("Remplissez le formulaire ci-dessous pour publier du contenu pédagogique (cours, vidéo, audio, écrit ou exercice).")}</p>
            <div className="space-y-4 max-w-2xl">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Titre *")}</label>
                <input
                  type="text"
                  value={newCourse.title}
                  onChange={(e) => setNewCourse({...newCourse, title: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder={tr("Ex: Introduction à la programmation")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Description *")}</label>
                <textarea
                  value={newCourse.description}
                  onChange={(e) => setNewCourse({...newCourse, description: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={3}
                  placeholder={tr("Description du contenu...")}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type de contenu *")}</label>
                  <select
                    value={newCourse.type}
                    onChange={(e) => setNewCourse({...newCourse, type: e.target.value as typeof newCourse.type})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="audio">{tr("🎧 Audio")}</option>
                    <option value="video">{tr("🎥 Vidéo")}</option>
                    <option value="written">{tr("📝 Écrit")}</option>
                    <option value="library">{tr("📖 Bibliothèque")}</option>
                    <option value="exercise">{tr("✏️ Exercice")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Niveau")}</label>
                  <select
                    value={newCourse.level}
                    onChange={(e) => setNewCourse({...newCourse, level: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="débutant">{tr("Débutant")}</option>
                    <option value="intermédiaire">{tr("Intermédiaire")}</option>
                    <option value="avancé">{tr("Avancé")}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Durée (minutes)")}</label>
                  <input
                    type="number"
                    value={newCourse.duration}
                    onChange={(e) => setNewCourse({...newCourse, duration: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Ex: 60"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Catégorie")}</label>
                  <input
                    type="text"
                    value={newCourse.category}
                    onChange={(e) => setNewCourse({...newCourse, category: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder={tr("Ex: Mathématiques")}
                  />
                </div>
              </div>
                {['written', 'library', 'exercise'].includes(newCourse.type) && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{newCourse.type === 'exercise' ? tr("Texte de l'exercice") : tr("Texte du cours")}</label>
                    <textarea
                      value={newCourse.texte}
                      onChange={(e) => setNewCourse({...newCourse, texte: e.target.value})}
                      rows={6}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder={tr("Écrivez ici…")}
                    />
                  </div>
                )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Fichier média (optionnel)")}</label>
                <input
                  type="file"
                  accept={newCourse.type === 'audio' ? 'audio/*' : newCourse.type === 'video' ? 'video/*' : '.pdf,image/*'}
                  onChange={(e) => setNewCourse({...newCourse, mediaFile: e.target.files?.[0] || null})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div className="flex flex-wrap gap-4 pt-4">
                <button
                  onClick={publishContent}
                  className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200 font-medium"
                >
                  {tr("📤 Publier le contenu")}
                </button>
                <button
                  type="button"
                  onClick={() => setNewCourse({
                    title: '',
                    description: '',
                    type: 'audio',
                    duration: '',
                    level: 'débutant',
                    category: '',
                    texte: '',
                    mediaFile: null
                  })}
                  className="px-6 py-3 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors duration-200"
                >
                  {tr("Effacer")}
                </button>
              </div>
            </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'progres' && (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-blue-500 to-purple-600 rounded-lg p-6 text-white">
              <h2 className="text-2xl font-bold mb-2">{tr("📊 Votre Progression")}</h2>
              <p className="opacity-90">{tr("Continuez vos efforts !")}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {progres.map((p) => (
                <div key={p.id} className="bg-white rounded-lg shadow-md p-6 border border-gray-200">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-gray-900">{p.courseTitle}</h3>
                    <span className="text-sm font-bold text-blue-600">{p.progress}%</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-3 mb-4">
                    <div className="bg-blue-600 h-3 rounded-full" style={{ width: `${p.progress}%` }}></div>
                  </div>
                  <p className="text-sm text-gray-600">{p.progress >= 100 ? tr("✅ Complété") : tr("En cours")}</p>
                </div>
              ))}
              {progres.length === 0 && <p className="text-gray-500 text-center py-8 col-span-full">{tr("Aucune formation suivie pour le moment.")}</p>}
            </div>

            {/* Suggestions de nouveaux cours */}
            {progres.some(p => p.progress >= 100) && (
              <div className="bg-green-50 rounded-lg p-6 border border-green-200">
                <h3 className="text-xl font-semibold text-green-900 mb-4">{tr("🎯 Cours suggérés pour vous")}</h3>
                <p className="text-green-800 mb-4">{tr("Vous progressez bien ! Voici d'autres cours qui pourraient vous intéresser :")}</p>
                <div className="flex gap-4">
                  <button
                    onClick={() => navigate('/education')}
                    className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200"
                  >
                    {tr("📚 Explorer les cours")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'certificats' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {certificates.map((cert) => (
              <div key={cert.id} className="bg-gradient-to-br from-yellow-100 to-orange-100 rounded-lg shadow-md p-6 border-2 border-yellow-400">
                <div className="text-6xl mb-4 text-center">🏅</div>
                <h3 className="font-semibold text-gray-900 mb-2 text-center">{cert.title}</h3>
                <p className="text-gray-700 text-sm mb-4 text-center">{cert.description}</p>
                <div className="text-center text-sm text-gray-600">
                  <p>{tr("Obtenu le")}{" "}{new Date(cert.receivedDate).toLocaleDateString(localeDate())}</p>
                  <p className="mt-2">{tr("Par")}{" "}{cert.issuedBy}</p>
                </div>
                <button
                  onClick={() => imprimerCertificat(cert, `${userData?.prenom || ''} ${userData?.nomFamille || ''}`.trim())}
                  className="w-full mt-4 px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-colors duration-200"
                >
                  {tr("📥 Télécharger")}
                </button>
              </div>
            ))}
            {certificates.length === 0 && (
              <div className="text-center text-gray-500 py-12 col-span-full">
                <div className="text-6xl mb-4">🎓</div>
                <p className="text-lg font-medium mb-2">{tr("Aucun certificat pour le moment")}</p>
                <p>{tr("Continuez vos cours pour obtenir des certificats de la part de l'administrateur !")}</p>
              </div>
            )}
          </div>
        )}

        {selectedCourse && <LectureCours cours={selectedCourse} onClose={() => setSelectedCourse(null)} />}

        {/* Formulaire de création de cours */}
        {showCreateForm && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-900">{tr("Créer un nouveau cours")}</h3>
                <button onClick={() => setShowCreateForm(false)} className="text-gray-500 hover:text-gray-700">
                  ✕
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Titre du cours *")}</label>
                  <input
                    type="text"
                    value={newCourse.title}
                    onChange={(e) => setNewCourse({...newCourse, title: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder={tr("Ex: Introduction à la programmation")}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Description *")}</label>
                  <textarea
                    value={newCourse.description}
                    onChange={(e) => setNewCourse({...newCourse, description: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    rows={3}
                    placeholder={tr("Description du cours...")}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type de cours *")}</label>
                    <select
                      value={newCourse.type}
                      onChange={(e) => setNewCourse({...newCourse, type: e.target.value as typeof newCourse.type})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    >
                      <option value="audio">{tr("🎧 Audio")}</option>
                      <option value="video">{tr("🎥 Vidéo")}</option>
                      <option value="written">{tr("📝 Écrit")}</option>
                      <option value="library">{tr("📖 Bibliothèque")}</option>
                      <option value="exercise">{tr("✏️ Exercice")}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Niveau")}</label>
                    <select
                      value={newCourse.level}
                      onChange={(e) => setNewCourse({...newCourse, level: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    >
                      <option value="débutant">{tr("Débutant")}</option>
                      <option value="intermédiaire">{tr("Intermédiaire")}</option>
                      <option value="avancé">{tr("Avancé")}</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Durée (minutes)")}</label>
                    <input
                      type="number"
                      value={newCourse.duration}
                      onChange={(e) => setNewCourse({...newCourse, duration: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                      placeholder="Ex: 60"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Catégorie")}</label>
                    <input
                      type="text"
                      value={newCourse.category}
                      onChange={(e) => setNewCourse({...newCourse, category: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                      placeholder={tr("Ex: Programmation")}
                    />
                  </div>
                </div>
                {['written', 'library', 'exercise'].includes(newCourse.type) && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{newCourse.type === 'exercise' ? tr("Texte de l'exercice") : tr("Texte du cours")}</label>
                    <textarea
                      value={newCourse.texte}
                      onChange={(e) => setNewCourse({...newCourse, texte: e.target.value})}
                      rows={6}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                      placeholder={tr("Écrivez ici…")}
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Fichier média (optionnel)")}</label>
                  <input
                    type="file"
                    accept={newCourse.type === 'audio' ? 'audio/*' : newCourse.type === 'video' ? 'video/*' : '.pdf,image/*'}
                    onChange={(e) => setNewCourse({...newCourse, mediaFile: e.target.files?.[0] || null})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  />
                </div>
                <div className="flex flex-wrap gap-4 mt-6">
                  <button
                    onClick={createCourse}
                    className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200"
                  >
                    {tr("✅ Créer le cours")}
                  </button>
                  <button
                    onClick={() => setShowCreateForm(false)}
                    className="px-6 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
                  >
                    {tr("❌ Annuler")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Formulaire d'octroi de permission (Admin uniquement) */}
        {showPermissionForm && isAdmin && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg p-6 w-full max-w-md">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-900">{tr("Accorder une permission")}</h3>
                <button onClick={() => setShowPermissionForm(false)} className="text-gray-500 hover:text-gray-700">
                  ✕
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Numéro H du professeur *")}</label>
                  <input
                    type="text"
                    value={newPermission.numeroH}
                    onChange={(e) => setNewPermission({...newPermission, numeroH: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                    placeholder="Ex: G1C1P1R1E1F1 1"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Type de cours *")}</label>
                  <select
                    value={newPermission.courseType}
                    onChange={(e) => setNewPermission({...newPermission, courseType: e.target.value as typeof newPermission.courseType})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                  >
                    <option value="audio">{tr("🎧 Audio")}</option>
                    <option value="video">{tr("🎥 Vidéo")}</option>
                    <option value="written">{tr("📝 Écrit")}</option>
                    <option value="library">{tr("📖 Bibliothèque")}</option>
                    <option value="exercise">{tr("✏️ Exercice")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Date d'expiration (optionnel)")}</label>
                  <input
                    type="date"
                    value={newPermission.expiresAt}
                    onChange={(e) => setNewPermission({...newPermission, expiresAt: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{tr("Notes (optionnel)")}</label>
                  <textarea
                    value={newPermission.notes}
                    onChange={(e) => setNewPermission({...newPermission, notes: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                    rows={3}
                    placeholder={tr("Notes sur la permission...")}
                  />
                </div>
                <div className="flex flex-wrap gap-4 mt-6">
                  <button
                    onClick={grantPermission}
                    className="px-6 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors duration-200"
                  >
                    {tr("✅ Accorder la permission")}
                  </button>
                  <button
                    onClick={() => setShowPermissionForm(false)}
                    className="px-6 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors duration-200"
                  >
                    {tr("❌ Annuler")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

