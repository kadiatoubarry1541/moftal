import { useTraduction, localeDate } from "../i18n/traduction";
import { useState, useEffect } from 'react'
import { getAllUsers, toggleUserStatus, deleteUser, getStats, getAllFamilies } from '../utils/adminApi'
import BadgeManager from './BadgeManager'

interface User {
  numeroH: string
  prenom: string
  nomFamille: string
  genre: 'HOMME' | 'FEMME' | 'AUTRE'
  dateNaissance: string
  isActive: boolean
  isVerified: boolean
  role: 'user' | 'admin' | 'super-admin'
  type: 'vivant' | 'defunt'
  /** NuméroH des enfants et des parents */
  children: string[]
  parents: string[]
  created_at: string
  lastLogin?: string
  email?: string
  tel1?: string | null
}

// Compte créé par l'inscription rapide (téléphone + mot de passe) : NuméroH provisoire
const isQuickAccount = (u: User) => (u.numeroH || '').startsWith('TMP-')

/** Famille listée par l'administration (/api/admin/families) */
interface FamilleAdmin {
  nomFamille: string
  memberCount: number
  members: User[]
}

interface Stats {
  totalUsers: number
  activeUsers: number
  inactiveUsers: number
  totalVivants: number
  totalDefunts: number
  totalAdmins: number
  totalFamilies: number
}

interface AdminPanelProps {
  userData: { numeroH?: string } | null
}

export function AdminPanel({ userData: _userData }: AdminPanelProps) {
  const { tr } = useTraduction()
  const HIDDEN_MASTER_NUMEROH = 'G7C7P7R7E7F7 7'
  const [activeTab, setActiveTab] = useState<'users' | 'families' | 'reports' | 'settings' | 'badges' | 'logos'>('users')
  const [users, setUsers] = useState<User[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [families, setFamilies] = useState<FamilleAdmin[]>([])
  const [selectedUser, setSelectedUser] = useState<User | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterRole, setFilterRole] = useState<string>('all')
  const [loading, setLoading] = useState(true)
  
  // Administrateur principal (compte 77)
  const isMasterAdmin = _userData?.numeroH === 'G7C7P7R7E7F7 7'

  useEffect(() => {
    loadUsers()
    loadStats()
    loadFamilies()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [])

  const loadUsers = async () => {
    try {
      setLoading(true)
      // L'administrateur principal peut voir TOUS les utilisateurs sans limite
      const limit = isMasterAdmin ? 10000 : 500
      const response = await getAllUsers({ limit })
      const safeUsers = (response.users || []).filter(
        (u: User) => u.numeroH !== HIDDEN_MASTER_NUMEROH
      )
      setUsers(safeUsers)
    } catch (err) {
      console.error('Erreur lors du chargement des utilisateurs:', err)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }

  const loadStats = async () => {
    try {
      const response = await getStats()
      setStats(response.stats || null)
    } catch (err) {
      console.error('Erreur lors du chargement des statistiques:', err)
    }
  }

  const loadFamilies = async () => {
    try {
      const response = await getAllFamilies()
      setFamilies(response.families || [])
    } catch (err) {
      console.error('Erreur lors du chargement des familles:', err)
    }
  }

  const filteredUsers = users.filter(user => {
    const prenom     = (user.prenom     || '').toLowerCase()
    const nomFamille = (user.nomFamille || '').toLowerCase()
    const numeroH    = (user.numeroH    || '').toLowerCase()
    const telephone  = (user.tel1       || '').replace(/[^0-9]/g, '')
    const search     = searchTerm.toLowerCase()
    const searchDigits = search.replace(/[^0-9]/g, '')
    const matchesSearch = !search || prenom.includes(search) || nomFamille.includes(search) || numeroH.includes(search)
      || (searchDigits.length >= 3 && telephone.includes(searchDigits))
    const matchesRole   = filterRole === 'all' || user.role === filterRole
    return matchesSearch && matchesRole
  })

  const handleDeleteUser = async (numeroH: string) => {
    const userToDelete = users.find(u => u.numeroH === numeroH)
    if (!userToDelete) return
    
    const confirmMessage = `${tr("Supprimer l'utilisateur {nom} ?", { nom: `${userToDelete.prenom} ${userToDelete.nomFamille} (${userToDelete.numeroH})` })}\n\n${tr("Son compte, ses données personnelles et ses liens familiaux seront effacés. Cette action est irréversible.")}\n\n${tr("Tapez SUPPRIMER pour confirmer :")}`
    
    const confirmation = prompt(confirmMessage)
    if (confirmation !== 'SUPPRIMER') {
      alert(tr("Suppression annulée"))
      return
    }
    
    try {
      await deleteUser(numeroH)
      
      // Recharger la liste
      await loadUsers()
      await loadStats()
      
      alert(tr("✅ Utilisateur {nom} supprimé.", { nom: `${userToDelete.prenom} ${userToDelete.nomFamille}` }))
    } catch (error) {
      console.error('Erreur lors de la suppression:', error)
      alert(`❌ ${(error as Error).message || tr("Impossible de supprimer l'utilisateur.")}`)
    }
  }

  const handleToggleUserStatus = async (numeroH: string) => {
    try {
      await toggleUserStatus(numeroH)
      
      // Mettre à jour localement
      setUsers(prev => prev.map(user => 
        user.numeroH === numeroH 
          ? { ...user, isActive: !user.isActive }
          : user
      ))
      
      await loadStats()
    } catch (error) {
      console.error('Erreur lors de la modification:', error)
      alert(`❌ ${(error as Error).message || tr("Impossible de modifier le statut.")}`)
    }
  }



  const getRoleBadge = (role: string) => {
    const map: Record<string, { text: string; cls: string }> = {
      'user': { text: 'Utilisateur', cls: 'bg-gray-100 text-gray-700' },
      'admin': { text: 'Admin', cls: 'bg-sky-100 text-sky-700' },
      'super-admin': { text: 'Super admin', cls: 'bg-emerald-100 text-emerald-700' }
    }
    const badge = map[role] || map['user']
    return (
      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>
        {tr(badge.text)}
      </span>
    )
  }

  const getStatusBadge = (isActive: boolean) => (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
      isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'
    }`}>
      {isActive ? tr("Actif") : tr("Inactif")}
    </span>
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex items-center gap-3 text-gray-600">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-emerald-500" />
          <p className="text-sm">{tr("Chargement du panneau d'administration...")}</p>
        </div>
      </div>
    )
  }


  return (
    <div className="bg-white rounded-2xl shadow-sm ring-1 ring-gray-100">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-gray-100">
        <h3 className="text-lg font-semibold text-gray-800">
          {tr("Panneau d'administration")}{" "}{isMasterAdmin && '👑'}
        </h3>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 ${
            isMasterAdmin 
              ? 'bg-purple-50 text-purple-700' 
              : 'bg-emerald-50 text-emerald-700'
          }`}>
            {isMasterAdmin ? tr("👑 Admin") : tr("Admin")}
          </span>
          {isMasterAdmin && (
            <span className="inline-flex items-center rounded-full bg-yellow-50 px-2 py-0.5 text-yellow-700">
              {tr("Accès complet")}
            </span>
          )}
        </div>
      </div>
      <div className="px-6 pt-3">
        <div className="flex gap-1 sm:gap-2 border-b border-gray-200 overflow-x-auto">
          {([
            { key: 'users', label: 'Utilisateurs' },
            { key: 'families', label: 'Familles' },
            { key: 'reports', label: 'Rapports' },
            { key: 'settings', label: 'Paramètres' },
            { key: 'badges', label: 'Badges' },
            { key: 'logos', label: 'Logos' }
          ] as const).map(tab => (
            <button
              key={tab.key}
              data-tab={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 sm:px-4 py-2 whitespace-nowrap flex-shrink-0 text-sm font-medium transition-colors ${
                activeTab === tab.key
                  ? 'border-b-2 border-emerald-500 text-emerald-700'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {tr(tab.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="px-6 py-6">
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <h4 className="text-base font-semibold text-gray-800">{tr("Gestion des utilisateurs")}</h4>
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <input
                  type="text"
                  placeholder={tr("Rechercher (nom, NuméroH, téléphone)...")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full md:w-72 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <select
                  value={filterRole}
                  onChange={(e) => setFilterRole(e.target.value)}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <option value="all">{tr("Tous les rôles")}</option>
                  <option value="user">{tr("Utilisateurs")}</option>
                  <option value="admin">{tr("Admins")}</option>
                  <option value="super-admin">{tr("Super admins")}</option>
                </select>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-gray-200 shadow-sm">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("Utilisateur")}</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("NumeroH")}</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("Rôle")}</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("Statut")}</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("Dernière connexion")}</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{tr("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filteredUsers.map(user => (
                    <tr key={user.numeroH} className="hover:bg-gray-50/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                            {isQuickAccount(user) ? '📱' : (user.prenom || '?').charAt(0)}
                          </div>
                          <div>
                            {isQuickAccount(user) ? (
                              <>
                                <div className="text-sm font-medium text-gray-900">{user.tel1 || 'Téléphone inconnu'}</div>
                                <div className="text-xs text-amber-700">{tr("Inscription rapide · profil à compléter")}</div>
                              </>
                            ) : (
                              <>
                                <div className="text-sm font-medium text-gray-900">{user.prenom} {user.nomFamille}</div>
                                <div className="text-xs text-gray-500">
                                  {[user.genre, user.dateNaissance, user.tel1].filter(Boolean).join(' • ')}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm font-mono text-gray-700 whitespace-nowrap">{user.numeroH}</td>
                      <td className="px-4 py-3">{getRoleBadge(user.role)}</td>
                      <td className="px-4 py-3">{getStatusBadge(user.isActive)}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {user.lastLogin ? new Date(user.lastLogin).toLocaleDateString(localeDate()) : tr("Jamais")}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            className="inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50"
                            onClick={() => setSelectedUser(user)}
                          >
                            {tr("Voir")}
                          </button>
                          <button
                            className={`inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-medium ring-1 ${
                              user.isActive
                                ? 'bg-amber-50 text-amber-700 ring-amber-200 hover:bg-amber-100'
                                : 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                            }`}
                            onClick={() => handleToggleUserStatus(user.numeroH)}
                          >
                            {user.isActive ? tr("Désactiver") : tr("Activer")}
                          </button>
                          <button
                            className="inline-flex items-center rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                            onClick={() => handleDeleteUser(user.numeroH)}
                          >
                            {tr("Supprimer")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'families' && (
          <div className="space-y-4">
            <h4 className="text-base font-semibold text-gray-800">{tr("Gestion des familles")}</h4>
            <div className="grid gap-4 md:grid-cols-2">
              {families.map((family, index) => (
                <div key={index} className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h5 className="min-w-0 break-words text-sm font-semibold text-gray-800">{tr("Famille")}{" "}{family.nomFamille}</h5>
                    <span className="text-xs text-gray-500">{family.memberCount}{" "}{tr("membres")}</span>
                  </div>
                  
                  <div className="space-y-2">
                    {family.members.slice(0, 5).map((member: User) => (
                      <div key={member.numeroH} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                        <div className="flex min-w-0 max-w-full items-center gap-3">
                          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 text-sm font-semibold">
                            {member.prenom.charAt(0)}
                          </div>
                          <div className="min-w-0 break-words">
                            <div className="text-sm font-medium text-gray-900">{member.prenom} {member.nomFamille}</div>
                            <div className="text-xs text-gray-500 [overflow-wrap:anywhere]">{member.numeroH} • {member.type}</div>
                          </div>
                        </div>
                        {getRoleBadge(member.role)}
                      </div>
                    ))}
                    {family.memberCount > 5 && (
                      <div className="text-center text-xs text-gray-500 pt-2">
                        + {family.memberCount - 5}{" "}{tr("autres membres")}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'reports' && (
          <div className="space-y-4">
            <h4 className="text-base font-semibold text-gray-800">{tr("Rapports et statistiques")}</h4>
            {stats ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Total utilisateurs", value: stats.totalUsers, cls: 'from-emerald-50 to-white text-emerald-700' },
                  { label: "Utilisateurs actifs", value: stats.activeUsers, cls: 'from-sky-50 to-white text-sky-700' },
                  { label: 'Vivants', value: stats.totalVivants, cls: 'from-green-50 to-white text-green-700' },
                  { label: 'Défunts', value: stats.totalDefunts, cls: 'from-gray-50 to-white text-gray-700' },
                  { label: 'Administrateurs', value: stats.totalAdmins, cls: 'from-amber-50 to-white text-amber-700' },
                  { label: 'Familles', value: stats.totalFamilies, cls: 'from-purple-50 to-white text-purple-700' },
                  { label: "Utilisateurs inactifs", value: stats.inactiveUsers, cls: 'from-rose-50 to-white text-rose-700' },
                ].map((s, i) => (
                  <div key={i} className={`rounded-xl border border-gray-200 bg-gradient-to-b ${s.cls} p-4 shadow-sm`}>
                    <div className="text-2xl font-bold">{s.value}</div>
                    <div className="text-sm text-gray-600">{tr(s.label)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center text-gray-500 py-8">
                {tr("Chargement des statistiques...")}
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-4">
            <h4 className="text-base font-semibold text-gray-800">{tr("Paramètres du système")}</h4>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-600">{tr("Nom de la plateforme")}</label>
                <input className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm" type="text" value="Moftal" readOnly />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-600">{tr("Version")}</label>
                <input className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm" type="text" value="1.0.0" readOnly />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-600">{tr("Base de données")}</label>
                <input className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm" type="text" value="PostgreSQL - conakry" readOnly />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'badges' && (
          <BadgeManager />
        )}

        {activeTab === 'logos' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-base font-semibold text-gray-800">{tr("Gestion des logos")}</h4>
              <button
                onClick={() => window.open('/admin/logos', '_blank')}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-200 text-sm"
              >
                {tr("🎨 Ouvrir la gestion des logos")}
              </button>
            </div>
            
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {[
                { name: 'Profil Standard', icon: '👤', color: '#3B82F6' },
                { name: 'Famille', icon: '👨‍👩‍👧‍👦', color: '#8B5CF6' },
                { name: 'Étudiant', icon: '🎓', color: '#F59E0B' },
                { name: 'Professionnel', icon: '💼', color: '#10B981' },
                { name: 'Religieux', icon: '🕌', color: '#EF4444' },
                { name: 'Communautaire', icon: '👥', color: '#06B6D4' },
                { name: 'VIP', icon: '⭐', color: '#F59E0B' },
                { name: 'Modérateur', icon: '🛡️', color: '#8B5CF6' }
              ].map((logo, index) => (
                <div key={index} className="bg-white rounded-lg border border-gray-200 px-1.5 py-4 sm:p-4 text-center hover:shadow-md transition-shadow duration-200">
                  <div 
                    className="text-2xl mb-2 mx-auto w-12 h-12 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: `${logo.color}20`, color: logo.color }}
                  >
                    {logo.icon}
                  </div>
                  <div className="text-xs font-medium text-gray-700 break-words">{logo.name}</div>
                </div>
              ))}
            </div>
            
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <div className="text-blue-600 text-xl">💡</div>
                <div>
                  <h5 className="font-medium text-blue-900 mb-1">{tr("Gestion des logos")}</h5>
                  <p className="text-sm text-blue-700">
                    {tr("Créez, modifiez et attribuez des logos à vos utilisateurs. Les logos montrent vite le statut et le rôle de chaque membre.")}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal de détails utilisateur */}
      {selectedUser && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <h4 className="text-base font-semibold text-gray-800">{tr("Détails de l'utilisateur")}</h4>
              <button
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
                onClick={() => setSelectedUser(null)}
                aria-label={tr("Fermer")}
              >
                ✕
              </button>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 text-lg font-semibold">
                  {isQuickAccount(selectedUser) ? '📱' : (selectedUser.prenom || '?').charAt(0)}
                </div>
                <div className="min-w-0 space-y-1 text-sm">
                  <div className="text-gray-900 font-medium">{selectedUser.prenom} {selectedUser.nomFamille}</div>
                  <div className="text-gray-700"><strong>{tr("NumeroH:")}</strong> <span className="font-mono">{selectedUser.numeroH}</span></div>
                  {isQuickAccount(selectedUser) && <div className="text-amber-700">{tr("Inscription rapide · profil à compléter")}</div>}
                  {selectedUser.tel1 && <div className="text-gray-700"><strong>{tr("Téléphone :")}</strong> {selectedUser.tel1}</div>}
                  <div className="text-gray-700"><strong>{tr("Genre:")}</strong> {selectedUser.genre}</div>
                  <div className="text-gray-700"><strong>{tr("Date de naissance:")}</strong> {selectedUser.dateNaissance || '—'}</div>
                  <div className="text-gray-700 flex items-center gap-2"><strong>{tr("Rôle :")}</strong> {getRoleBadge(selectedUser.role)}</div>
                  <div className="text-gray-700 flex items-center gap-2"><strong>{tr("Statut:")}</strong> {getStatusBadge(selectedUser.isActive)}</div>
                  <div className="text-gray-700"><strong>{tr("Enfants :")}</strong> {selectedUser.children?.length ?? 0}</div>
                  <div className="text-gray-700"><strong>{tr("Membre depuis :")}</strong> {new Date(selectedUser.created_at).toLocaleDateString(localeDate())}</div>
                  <div className="text-gray-700"><strong>{tr("Type:")}</strong> {selectedUser.type === 'vivant' ? tr("Vivant") : tr("Défunt")}</div>
                  {selectedUser.email && <div className="text-gray-700 break-words min-w-0"><strong>{tr("E-mail :")}</strong> {selectedUser.email}</div>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
