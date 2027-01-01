import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from '../components/BoutonRetour';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DonServeur } from '../types/compteFamille';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');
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

export default function Solidarite() {
  const { tr } = useTraduction()
  const [userData, setUserData] = useState<UserData | null>(null);
  const [activeTab, setActiveTab] = useState<'pauvres' | 'dons'>('pauvres');
  const [poorPeople, setPoorPeople] = useState<PoorPerson[]>([]);
  const [loadError, setLoadError] = useState('');
  const [donations, setDonations] = useState<Donation[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDonationForm, setShowDonationForm] = useState(false);
  const [selectedPoorPerson, setSelectedPoorPerson] = useState<PoorPerson | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUrgency, setSelectedUrgency] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const navigate = useNavigate();

  const [donationForm, setDonationForm] = useState({
    amount: '',
    currency: 'FG',
    type: 'money' as 'money' | 'food' | 'clothing' | 'medicine' | 'other',
    description: '',
    recipient: ''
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
      loadData();
    } catch {
      navigate("/login");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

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

  const loadPoorPeople = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/zakat/poor-people`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success !== false) {
        setPoorPeople(data.poorPeople || []);
        setLoadError('');
      } else {
        // Jamais de personnes inventées affichées comme réelles
        setPoorPeople([]);
        setLoadError(trHors(data.message || 'Impossible de charger la liste des bénéficiaires.'));
      }
    } catch (error) {
      console.error('Erreur lors du chargement des pauvres:', error);
      setPoorPeople([]);
      setLoadError(trHors('Impossible de charger la liste des bénéficiaires : vérifiez votre connexion.'));
    }
  };

  const loadDonations = async () => {
    try {
      const token = localStorage.getItem("token");
      // Historique réel des dons enregistrés en base (opérations « don_au_pauvre »)
      const response = await fetch(`${API_BASE}/api/zakat/mes-dons`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        setDonations((data.dons || []).map((d: DonServeur, i: number): Donation => ({
          id: `${d.created_at || ''}-${i}`,
          donor: userData?.numeroH || '',
          donorName: d.de_nom || '',
          recipient: '',
          recipientName: d.vers_nom || '',
          amount: parseFloat(String(d.montant)) || 0,
          currency: d.currency || 'GNF',
          type: 'money',
          description: d.description || '',
          status: d.statut === 'confirme' ? 'completed' : 'pending',
          createdAt: d.created_at
        })));
      } else {
        console.error('Erreur lors du chargement des dons:', data.message);
        setDonations([]);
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

    // Le don passe par le compte Zakat (argent, en GNF) : enregistré en base
    if (donationForm.type !== 'money' || donationForm.currency !== 'FG') {
      alert(tr("Pour le moment, seuls les dons en argent (Franc Guinéen) depuis votre compte Zakat sont possibles."));
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_BASE}/api/zakat/donner-au-pauvre/${encodeURIComponent(selectedPoorPerson.id)}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          montant: parseFloat(donationForm.amount),
          description: donationForm.description || undefined
        })
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok && data.success) {
        alert(trHors(data.message || 'Don effectué avec succès !'));
        setShowDonationForm(false);
        loadDonations();
        loadPoorPeople();
      } else {
        alert(trHors(data.message || 'Erreur lors du don'));
      }
    } catch (error) {
      console.error('Erreur lors du don:', error);
      alert(tr("Erreur lors du don : vérifiez votre connexion."));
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
      case 'critical': return 'Critique';
      case 'high': return 'Élevée';
      case 'medium': return 'Moyenne';
      case 'low': return 'Faible';
      default: return 'Inconnue';
    }
  };

  if (loading) {
    return (
      <div className="relative min-h-screen bg-gray-50 flex items-center justify-center">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">{tr("Chargement des données de dons...")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between items-center py-6 gap-3">
            <div>
              <h1 className="text-3xl font-bold text-gray-900">{tr("🤝 Solidarité")}</h1>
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
          <nav className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1 py-2">
            {[
              { id: 'pauvres', label: 'Liste des Pauvres', icon: '👥' },
              { id: 'dons', label: 'Mes Dons', icon: '💝' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`flex flex-col items-center justify-center gap-1 px-2 py-2 sm:px-4 sm:py-3 rounded-lg font-medium text-xs sm:text-sm transition-all ${
                  activeTab === tab.id
                    ? 'bg-green-500 text-white shadow-md'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                <span className="text-base sm:text-lg">{tab.icon}</span>
                <span className="text-center leading-tight">{tr(tab.label)}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {activeTab === 'pauvres' && (
          <div className="space-y-6">
            {/* Search and Filters */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <input
                  type="text"
                    placeholder={tr("Rechercher par nom ou localisation...")}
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
                  <option value="">{tr("Toutes les urgences")}</option>
                  <option value="critical">{tr("Critique")}</option>
                  <option value="high">{tr("Élevée")}</option>
                  <option value="medium">{tr("Moyenne")}</option>
                  <option value="low">{tr("Faible")}</option>
                </select>
                <select
                  value={selectedLocation}
                  onChange={(e) => setSelectedLocation(e.target.value)}
                  className="border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">{tr("Toutes les villes")}</option>
                  <option value="Conakry">{tr("Conakry")}</option>
                  <option value="Kindia">{tr("Kindia")}</option>
                  <option value="Kankan">{tr("Kankan")}</option>
                  <option value="Labé">{tr("Labé")}</option>
                  <option value="N\'Zérékoré">{tr("N'Zérékoré")}</option>
              </select>
              </div>
            </div>

            {/* Liste des pauvres */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">{tr("👥 Liste des Pauvres")}</h2>
              <div className="mb-4 p-4 bg-blue-50 rounded-lg">
                <p className="text-sm text-gray-700">
                  <strong>{tr("Note importante :")}</strong>{" "}{tr("Cette page est destinée aux")}{" "}<strong>{tr("dons généraux (Sadaqah)")}</strong>{" "}{tr("qui peuvent être donnés à tous les pauvres, quelle que soit leur religion. Pour les dons spécifiques aux musulmans (Zakat), veuillez utiliser la page")}{" "}<strong>{tr("Zaka (Musulman)")}</strong>.
                </p>
              </div>
              {loadError && (
                <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-lg text-sm">{trHors(loadError)}</div>
              )}
              {!loadError && filteredPoorPeople.length === 0 && (
                <div className="mb-4 p-4 bg-gray-50 text-gray-600 rounded-lg text-sm">{tr("Aucun bénéficiaire pour le moment.")}</div>
              )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredPoorPeople.map((person) => (
                  <div key={person.id} className="border rounded-lg p-6 hover:shadow-md transition-shadow">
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
                        <span>{person.age}{" "}{tr("ans")}</span>
                    </div>
                      <div className="flex items-center text-sm text-gray-600">
                        <span className="mr-2">📍</span>
                        <span>{person.location}</span>
                      </div>
                      <div className="flex items-center text-sm text-gray-600">
                        <span className="mr-2">👥</span>
                        <span>{person.familySize}{" "}{tr("personnes")}</span>
                      </div>
                      {person.occupation && (
                        <div className="flex items-center text-sm text-gray-600">
                          <span className="mr-2">💼</span>
                          <span>{person.occupation}</span>
                        </div>
                      )}
                  </div>
                  
                  <div className="mb-4">
                      <h4 className="font-medium text-gray-900 mb-2">{tr("Situation:")}</h4>
                      <p className="text-sm text-gray-600">{person.situation}</p>
                  </div>
                  
                  <div className="mb-4">
                      <h4 className="font-medium text-gray-900 mb-2">{tr("Besoins:")}</h4>
                    <div className="flex flex-wrap gap-1">
                      {person.needs.map((need, index) => (
                          <span key={index} className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs">
                          {need}
                        </span>
                      ))}
                    </div>
                  </div>
                  
                    {person.healthCondition && (
                  <div className="mb-4">
                        <h4 className="font-medium text-gray-900 mb-1">{tr("État de santé:")}</h4>
                        <p className="text-sm text-gray-600">{person.healthCondition}</p>
                  </div>
                    )}

                    <div className="mb-4">
                      <h4 className="font-medium text-gray-900 mb-1">{tr("Contact:")}</h4>
                      {person.contactInfo.phone && (
                        <p className="text-sm text-gray-600">📞 {person.contactInfo.phone}</p>
                      )}
                      <p className="text-sm text-gray-600">📍 {person.contactInfo.address}</p>
                    </div>

                    <div className="flex space-x-2">
                    <button
                        onClick={() => handleDonation(person)}
                        className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg transition-colors"
                      >
                        {tr("💝 Aider")}
                    </button>
                      <button className="flex-1 bg-gray-600 hover:bg-gray-700 text-white py-2 px-4 rounded-lg transition-colors">
                        {tr("📞 Contacter")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            </div>
          </div>
        )}

        {activeTab === 'dons' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">{tr("💝 Mes Dons")}</h2>
              <div className="space-y-4">
                {donations.map((donation) => (
                  <div key={donation.id} className="border rounded-lg p-4">
                    <div className="flex justify-between items-start">
                    <div>
                        <h3 className="font-semibold text-gray-900">
                          {tr("Don à")}{" "}{donation.recipientName}
                        </h3>
                        <p className="text-sm text-gray-600">
                          {tr("Montant:")}{" "}{donation.amount.toLocaleString()} {donation.currency}
                        </p>
                        <p className="text-sm text-gray-600">
                          {tr("Type:")}{" "}{donation.type === 'money' ? tr("Argent") :
                                 donation.type === 'food' ? tr("Nourriture") :
                                 donation.type === 'clothing' ? tr("Vêtements") :
                                 donation.type === 'medicine' ? tr("Médicaments") : tr("Autre")}
                        </p>
                        {donation.description && (
                          <p className="text-sm text-gray-600">{tr("Description:")}{" "}{donation.description}</p>
                        )}
                        <p className="text-sm text-gray-600">
                          {tr("Date:")}{" "}{new Date(donation.createdAt).toLocaleDateString()}
                        </p>
                    </div>
                      <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                        donation.status === 'completed' ? 'bg-green-100 text-green-800' :
                        donation.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                        'bg-red-100 text-red-800'
                      }`}>
                        {donation.status === 'completed' ? tr("Effectué") :
                         donation.status === 'pending' ? tr("En attente") : tr("Annulé")}
                      </span>
                    </div>
                  </div>
                ))}
                {donations.length === 0 && (
                  <div className="text-center py-8">
                    <p className="text-gray-500">{tr("Aucun don effectué")}</p>
                  </div>
                )}
                  </div>
                </div>
          </div>
        )}
      </div>

      {/* Modal de don */}
      {showDonationForm && selectedPoorPerson && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              {tr("💝 Faire un Don à")}{" "}{selectedPoorPerson.prenom} {selectedPoorPerson.nomFamille}
              </h3>
              <div className="space-y-4">
                <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("Type de don")}
                </label>
                <select
                  value={donationForm.type}
                  onChange={(e) => setDonationForm({...donationForm, type: e.target.value as typeof donationForm.type})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="money">{tr("Argent")}</option>
                  <option value="food">{tr("Nourriture")}</option>
                  <option value="clothing">{tr("Vêtements")}</option>
                  <option value="medicine">{tr("Médicaments")}</option>
                  <option value="other">{tr("Autre")}</option>
                </select>
                </div>
                <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("Montant/Valeur")}
                </label>
                <input
                  type="number"
                  value={donationForm.amount}
                  onChange={(e) => setDonationForm({...donationForm, amount: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={tr("Montant en FG")}
                />
                </div>
                <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("Devise")}
                </label>
                <select
                  value={donationForm.currency}
                  onChange={(e) => setDonationForm({...donationForm, currency: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="FG">{tr("Franc Guinéen (FG)")}</option>
                  <option value="USD">{tr("Dollar US (USD)")}</option>
                  <option value="EUR">{tr("Euro (EUR)")}</option>
                </select>
                  </div>
                  <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("Description (optionnel)")}
                </label>
                <textarea
                  value={donationForm.description}
                  onChange={(e) => setDonationForm({...donationForm, description: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  rows={3}
                  placeholder={tr("Description du don...")}
                />
                  </div>
              </div>
            <div className="flex space-x-3 mt-6">
                <button
                onClick={() => setShowDonationForm(false)}
                className="flex-1 bg-gray-300 hover:bg-gray-400 text-gray-700 py-2 px-4 rounded-lg transition-colors"
              >
                {tr("Annuler")}
                </button>
                <button
                onClick={submitDonation}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg transition-colors"
                >
                {tr("Effectuer le don")}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}

