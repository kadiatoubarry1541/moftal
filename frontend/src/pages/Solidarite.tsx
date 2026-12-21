import { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { isAdmin } from '../utils/auth';
import ProSection from '../components/ProSection';
import { sortAnyByProximity, getUserGeoContext, requestGPS, type UserGeoContext } from '../utils/proximity';
import { useI18n } from '../i18n/useI18n';
import type { DonServeur } from '../types/compteFamille';

// Récit (Histoire de l'Humanité) : déplacé ici, juste après Racines. Son contenu ne change pas.

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  [key: string]: unknown;
}

interface PoorPerson {
  id: string;
  numeroH: string;
  prenom: string;
  nomFamille: string;
  age: number;
  location: string;
  situation: string;
  needs: string[];
  urgency: 'low' | 'medium' | 'high' | 'critical';
  contactInfo: {
    phone?: string;
    email?: string;
    address: string;
  };
  verifiedBy: string;
  verifiedAt: string;
  isActive: boolean;
  donations: unknown[];
  totalDonations: number;
  profilePicture?: string;
  familySize?: number;
  occupation?: string;
  healthCondition?: string;
}

interface Donation {
  id: string;
  donor: string;
  donorName: string;
  recipient: string;
  recipientName: string;
  amount: number;
  currency: string;
  type: 'money' | 'food' | 'clothing' | 'medicine' | 'other';
  description: string;
  status: 'pending' | 'completed' | 'cancelled';
  createdAt: string;
  completedAt?: string;
}


export default function Solidarite({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  const [userData, setUserData] = useState<UserData | null>(null);
  const [activeTab, setActiveTab] = useState<'dons' | 'zaka' | 'ong'>('dons');
  const [donsSubTab, setDonsSubTab] = useState<'pauvres' | 'mes-dons'>('pauvres');
  const [rawPoorPeople, setRawPoorPeople] = useState<PoorPerson[]>([]);
  const [poorLoadError, setPoorLoadError] = useState('');
  const [userGeo, setUserGeo] = useState<UserGeoContext>(getUserGeoContext());
  const poorPeople = useMemo(() => sortAnyByProximity(rawPoorPeople, userGeo), [rawPoorPeople, userGeo]);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDonationForm, setShowDonationForm] = useState(false);
  const [selectedPoorPerson, setSelectedPoorPerson] = useState<PoorPerson | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUrgency, setSelectedUrgency] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const navigate = useNavigate();

  // S'assurer que l'onglet actif est toujours valide pour l'utilisateur
  useEffect(() => {
    if (!userData) return;
    const canSeeZaka = userData.religion === 'Islam' || isAdmin(userData);
    if (!canSeeZaka && activeTab === 'zaka') {
      setActiveTab('dons');
    }
  }, [userData, activeTab]);

  const [donationForm, setDonationForm] = useState({
    amount: '',
    currency: 'FG',
    type: 'money' as 'money' | 'food' | 'clothing' | 'medicine' | 'other',
    description: '',
    recipient: ''
  });



  const loadPoorPeople = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/api/zakat/poor-people`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success !== false) {
        setRawPoorPeople(data.poorPeople || []);
        setPoorLoadError('');
      } else {
        // Jamais de personnes ni de numéros inventés affichés comme réels
        setRawPoorPeople([]);
        setPoorLoadError(data.message || 'Impossible de charger la liste des familles en difficulté.');
      }
    } catch (error) {
      console.error('Erreur lors du chargement:', error);
      setRawPoorPeople([]);
      setPoorLoadError('Impossible de charger la liste des familles en difficulté : vérifiez votre connexion.');
    }
  };

  const loadDonations = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/api/zakat/mes-dons`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const data = await response.json();
        const dons: Donation[] = (data.dons || []).map((d: DonServeur, i: number) => ({
          id: String(i),
          donor: userData?.numeroH || '',
          donorName: d.de_nom,
          recipient: '',
          recipientName: d.vers_nom,
          amount: parseFloat(String(d.montant)),
          currency: d.currency,
          type: 'money',
          description: d.description,
          status: d.statut === 'confirme' ? 'completed' : 'pending',
          createdAt: d.created_at,
        }));
        setDonations(dons);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des dons:', error);
    }
  };

  const handleDonation = (poorPerson: PoorPerson) => {
    setSelectedPoorPerson(poorPerson);
    setDonationForm({
      amount: '',
      currency: 'FG',
      type: 'money',
      description: '',
      recipient: poorPerson.id
    });
    setShowDonationForm(true);
  };

  const submitDonation = async () => {
    if (!donationForm.amount || !selectedPoorPerson) return;

    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/api/zakat/donner-au-pauvre/${selectedPoorPerson.id}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          montant: parseFloat(donationForm.amount),
          description: donationForm.description,
        })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        alert(data.message || 'Don effectué avec succès !');
        setShowDonationForm(false);
        loadDonations();
        loadPoorPeople();
      } else {
        alert(data.message || 'Erreur lors du don');
      }
    } catch (error) {
      console.error('Erreur lors du don:', error);
      alert('Erreur lors du don');
    }
  };

  const filteredPoorPeople = poorPeople.filter(person => {
    const matchesSearch = person.prenom.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         person.nomFamille.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         person.location.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesUrgency = !selectedUrgency || person.urgency === selectedUrgency;
    const matchesLocation = !selectedLocation || person.location === selectedLocation;
    return matchesSearch && matchesUrgency && matchesLocation;
  });

  const getUrgencyColor = (urgency: string) => {
    switch (urgency) {
      case 'critical': return 'bg-red-100 text-red-800';
      case 'high': return 'bg-orange-100 text-orange-800';
      case 'medium': return 'bg-yellow-100 text-yellow-800';
      case 'low': return 'bg-green-100 text-green-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getUrgencyLabel = (urgency: string) => {
    switch (urgency) {
      case 'critical': return t('solidarite.urgency_critical');
      case 'high': return t('solidarite.urgency_high');
      case 'medium': return t('solidarite.urgency_medium');
      case 'low': return t('solidarite.urgency_low');
      default: return t('solidarite.urgency_unknown');
    }
  };

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5002';

  const loadData = async () => {
    try {
      setLoading(true);
      await Promise.all([
        loadPoorPeople(),
        loadDonations()
      ]);
    } catch (error) {
      console.error('Erreur lors du chargement des données:', error);
    } finally {
      setLoading(false);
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
    } catch {
      navigate("/login");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  // GPS silencieux
  useEffect(() => {
    requestGPS().then(coords => {
      if (coords) setUserGeo(prev => ({ ...prev, coords }));
    });
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Chargement...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* En-tête : seulement en page seule — dans Famille, le bandeau du haut porte déjà le titre et le retour */}
      {!embedded && (
        <div className="bg-white shadow-sm border-b">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between items-center gap-3 py-3">
              <h1 className="text-xl font-bold text-gray-900">🤝 {t('nav.dons')}</h1>
              <button
                onClick={() => navigate('/moi')}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-1.5 rounded-lg text-sm transition-colors"
              >
                {t('btn.back_arrow')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav className="flex flex-nowrap gap-1 py-2">
            {[
              { id: 'dons', label: t('solidarite.tab_dons'), icon: '🤝' },
              // Onglet Zaka uniquement pour les musulmans (ou admin)
              ...(userData && (userData.religion === 'Islam' || isAdmin(userData))
                ? [{ id: 'zaka', label: t('solidarite.tab_zaka'), icon: '🤲' as const }]
                : []),
              { id: 'ong', label: t('solidarite.tab_ong'), icon: '🌍' },
              { id: 'racines', label: t('solidarite.tab_racines'), icon: '🌿' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.id === 'zaka') navigate('/zaka');
                  else if (tab.id === 'racines') navigate('/solidarite/racines');
                  else setActiveTab(tab.id as typeof activeTab);
                }}
                className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-lg font-medium text-[10px] transition-all ${
                  activeTab === tab.id
                    ? 'bg-green-500 text-white shadow-md'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                <span className="text-sm leading-none">{tab.icon}</span>
                <span className="text-center leading-tight line-clamp-2 break-words">{tab.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {activeTab === 'dons' && (
          <div className="space-y-6">
            {/* Navigation sous-onglets pour Dons */}
            <div className="bg-white border-b">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <nav className="flex gap-2 py-2">
                  {[
                    { id: 'pauvres', label: t('solidarite.subtab_pauvres'), icon: '👥' },
                    { id: 'mes-dons', label: t('solidarite.subtab_mes_dons'), icon: '💝' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setDonsSubTab(tab.id as typeof donsSubTab)}
                      className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-medium text-xs sm:text-sm transition-all ${
                        donsSubTab === tab.id
                          ? 'bg-green-500 text-white shadow-md'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      <span className="text-sm leading-none">{tab.icon}</span>
                      <span className="leading-tight whitespace-nowrap">{tab.label}</span>
                    </button>
                  ))}
                </nav>
              </div>
            </div>

            {donsSubTab === 'pauvres' && (
              <div className="space-y-6">
                {/* Search and Filters */}
                <div className="bg-white rounded-lg shadow-sm p-6">
                  <div className="flex flex-col md:flex-row gap-4">
                    <div className="flex-1">
                      <input
                        type="text"
                        placeholder={t('solidarite.search_placeholder')}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <select
                      value={selectedUrgency}
                      onChange={(e) => setSelectedUrgency(e.target.value)}
                      className="border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">{t('solidarite.all_urgencies')}</option>
                      <option value="critical">{t('solidarite.urgency_critical')}</option>
                      <option value="high">{t('solidarite.urgency_high')}</option>
                      <option value="medium">{t('solidarite.urgency_medium')}</option>
                      <option value="low">{t('solidarite.urgency_low')}</option>
                    </select>
                    <select
                      value={selectedLocation}
                      onChange={(e) => setSelectedLocation(e.target.value)}
                      className="border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">{t('solidarite.all_cities')}</option>
                      <option value="Conakry">Conakry</option>
                      <option value="Kindia">Kindia</option>
                      <option value="Kankan">Kankan</option>
                      <option value="Labé">Labé</option>
                      <option value="N\'Zérékoré">N'Zérékoré</option>
                    </select>
                  </div>
                </div>

                {/* Liste des pauvres */}
                <div className="bg-white rounded-lg shadow-sm p-6">
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">👥 {t('solidarite.subtab_pauvres')}</h2>
                  <div className="mb-4 p-4 bg-blue-50 rounded-lg space-y-2">
                    <p className="text-sm text-gray-700">
                      <strong>Note importante :</strong> Cette page est destinée aux <strong>dons généraux (Sadaqah)</strong> qui peuvent être donnés à tous les pauvres, quelle que soit leur religion. Pour les dons spécifiques aux musulmans (Zakat), veuillez utiliser la page <strong>Zaka (Musulman)</strong>.
                    </p>
                    <p className="text-sm text-gray-600 mt-2">
                      <strong>Comment cette liste est alimentée :</strong> Lorsqu'une famille rencontre un problème qu'elle ne peut pas gérer seule, elle le signale ici. Deux types de problèmes sont reconnus :<br/>
                      <span className="inline-flex items-center gap-1 mt-1">🏥 <strong>Problème de santé</strong> — maladie, blessure, handicap, frais médicaux</span><br/>
                      <span className="inline-flex items-center gap-1">🍽️ <strong>Problème de nourriture</strong> — manque de repas, famille sans ressources alimentaires</span>
                    </p>
                  </div>
                  {poorLoadError ? (
                    <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-lg text-sm">{poorLoadError}</div>
                  ) : filteredPoorPeople.length === 0 && (
                    <div className="mb-4 p-4 bg-gray-50 text-gray-600 rounded-lg text-sm">Aucune famille signalée pour le moment.</div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
                    {filteredPoorPeople.map((person) => (
                      <div key={person.id} className="border rounded-lg p-3 sm:p-6 hover:shadow-md transition-shadow">
                        {/* Photo de profil */}
                        {person.profilePicture && (
                          <div className="flex justify-center mb-4">
                            <img
                              src={person.profilePicture}
                              alt={`${person.prenom} ${person.nomFamille}`}
                              className="w-20 h-20 rounded-full object-cover border-2 border-blue-200"
                              onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                            />
                          </div>
                        )}
                        <div className="flex justify-between items-start mb-3">
                          <h3 className="text-lg font-semibold text-gray-900">
                            {person.prenom} {person.nomFamille}
                          </h3>
                          <span className={`px-2 py-1 rounded text-xs font-medium ${getUrgencyColor(person.urgency)}`}>
                            {getUrgencyLabel(person.urgency)}
                          </span>
                        </div>

                        <div className="space-y-2 mb-4">
                          <div className="flex items-center text-sm text-gray-600">
                            <span className="mr-2">🎂</span>
                            <span>{person.age} {t('solidarite.years_old')}</span>
                          </div>
                          <div className="flex items-center text-sm text-gray-600">
                            <span className="mr-2">📍</span>
                            <span>{person.location}</span>
                          </div>
                          {person.familySize && (
                            <div className="flex items-center text-sm text-gray-600">
                              <span className="mr-2">👥</span>
                              <span>{person.familySize} {t('solidarite.people_count')}</span>
                            </div>
                          )}
                        </div>

                        <div className="mb-4">
                          <h4 className="font-medium text-gray-900 mb-2">{t('solidarite.situation_label')}</h4>
                          <p className="text-sm text-gray-600">{person.situation}</p>
                        </div>

                        <div className="mb-4">
                          <h4 className="font-medium text-gray-900 mb-2">{t('solidarite.needs_label')}</h4>
                          <div className="flex flex-wrap gap-1">
                            {person.needs.map((need, index) => (
                              <span key={index} className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs">
                                {need}
                              </span>
                            ))}
                          </div>
                        </div>

                        <button
                          onClick={() => handleDonation(person)}
                          className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg transition-colors"
                        >
                          {t('solidarite.donate_btn')}
                        </button>
                      </div>
                    ))}
                  </div>
                  {filteredPoorPeople.length === 0 && (
                    <div className="text-center py-8">
                      <p className="text-gray-500">{t('solidarite.no_person_found')}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {donsSubTab === 'mes-dons' && (
              <div className="space-y-6">
                <div className="bg-white rounded-lg shadow-sm p-6">
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">💝 {t('solidarite.subtab_mes_dons')}</h2>
                  <div className="space-y-4">
                    {donations.map((donation) => (
                      <div key={donation.id} className="border rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div>
                            <h3 className="font-semibold text-gray-900">
                              {t('solidarite.donation_to')} {donation.recipientName}
                            </h3>
                            <p className="text-sm text-gray-600">
                              {t('solidarite.amount_label')} {donation.amount.toLocaleString()} {donation.currency}
                            </p>
                            <p className="text-sm text-gray-600">
                              {t('solidarite.type_label')} {donation.type === 'money' ? t('solidarite.type_money') :
                                     donation.type === 'food' ? t('solidarite.type_food') :
                                     donation.type === 'clothing' ? t('solidarite.type_clothing') :
                                     donation.type === 'medicine' ? t('solidarite.type_medicine') : t('solidarite.type_other')}
                            </p>
                            {donation.description && (
                              <p className="text-sm text-gray-600">{t('solidarite.description_label')} {donation.description}</p>
                            )}
                            <p className="text-sm text-gray-600">
                              {t('solidarite.date_label')} {new Date(donation.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                            donation.status === 'completed' ? 'bg-green-100 text-green-800' :
                            donation.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                            'bg-red-100 text-red-800'
                          }`}>
                            {donation.status === 'completed' ? t('solidarite.status_completed') :
                             donation.status === 'pending' ? t('solidarite.status_pending') : t('solidarite.status_cancelled')}
                          </span>
                        </div>
                      </div>
                    ))}
                    {donations.length === 0 && (
                      <div className="text-center py-8">
                        <p className="text-gray-500">{t('solidarite.no_donation')}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'zaka' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow-sm p-8 text-center">
              <h2 className="text-2xl font-bold text-gray-900 mb-6">🤲 {t('solidarite.tab_zaka')}</h2>
              <p className="text-gray-600 mb-6">{t('solidarite.zaka_desc')}</p>
              <p className="text-gray-600 mb-6">{t('solidarite.zaka_moved')}</p>
              <Link
                to="/zaka"
                className="inline-block bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-lg transition-colors"
              >
                {t('solidarite.zaka_open_btn')}
              </Link>
            </div>
          </div>
        )}

        {activeTab === 'ong' && (
          <div className="space-y-6">

            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-2">🌍 {t('solidarite.ong_title')}</h2>
              <p className="text-gray-600 mb-6">
                Découvrez les organisations non gouvernementales inscrites. Vous pouvez les contacter pour des projets de solidarité, prendre rendez-vous ou leur envoyer des messages.
              </p>
              <ProSection
                type="ngo"
                title="Organisations inscrites"
                icon="🌍"
                description=""
                hideEmptyMessage={false}
              />
            </div>
          </div>
        )}
      </div>

      {/* Modal de don */}
      {showDonationForm && selectedPoorPerson && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              💝 Faire un Don à {selectedPoorPerson.prenom} {selectedPoorPerson.nomFamille}
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Type de don
                </label>
                <select
                  value={donationForm.type}
                  onChange={(e) => setDonationForm({...donationForm, type: e.target.value as typeof donationForm.type})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="money">Argent</option>
                  <option value="food">Nourriture</option>
                  <option value="clothing">Vêtements</option>
                  <option value="medicine">Médicaments</option>
                  <option value="other">Autre</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Montant/Valeur
                </label>
                <input
                  type="number"
                  value={donationForm.amount}
                  onChange={(e) => setDonationForm({...donationForm, amount: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Montant en FG"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Devise
                </label>
                <select
                  value={donationForm.currency}
                  onChange={(e) => setDonationForm({...donationForm, currency: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="FG">Franc Guinéen (FG)</option>
                  <option value="USD">Dollar US (USD)</option>
                  <option value="EUR">Euro (EUR)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Description (optionnel)
                </label>
                <textarea
                  value={donationForm.description}
                  onChange={(e) => setDonationForm({...donationForm, description: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  rows={3}
                  placeholder="Description du don..."
                />
              </div>
            </div>
            <div className="flex space-x-3 mt-6">
              <button
                onClick={() => setShowDonationForm(false)}
                className="flex-1 bg-gray-300 hover:bg-gray-400 text-gray-700 py-2 px-4 rounded-lg transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={submitDonation}
                disabled={!donationForm.amount || parseFloat(donationForm.amount) <= 0}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed text-white py-2 px-4 rounded-lg transition-colors"
              >
                Effectuer le don
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

