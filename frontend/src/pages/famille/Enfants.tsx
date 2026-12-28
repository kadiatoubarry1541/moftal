import { trHors } from "../../i18n/traduction";
import { BoutonEcrire } from '../../components/AvatarPersonne'
import { useTraduction } from "../../i18n/traduction";
import { useEffect, useState } from 'react'
import { isAdmin, getNumeroHForDisplay } from '../../utils/auth'
import { MediaUploader } from '../../components/MediaUploader'
import { AddPersonModal } from '../../components/AddPersonModal'
import AjouterEnfantModal from '../../components/AjouterEnfantModal'
import ChampPersonne from '../../components/ChampPersonne'
import { FicheEnfantActions, AnnulerFusionFiche, DemandesFichesEnfants } from '../../components/FicheEnfantActions'
import type { UserData } from "../../utils/auth";
import OffreGalerie from '../../components/OffreGalerie'
import { avertirOffre, ajouterDureeVideo, type Offre } from '../../utils/offreGaleries'
import BoutonRetour from '../../components/BoutonRetour'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'


interface ChildLink {
  id: string
  parentNumeroH: string
  childNumeroH: string
  codeLiaison: string
  numeroMaternite?: string
  parentType: 'pere' | 'mere'
  child?: {
    numeroH: string
    prenom: string
    nomFamille: string
    dateNaissance?: string
    photo?: string
    genre?: string
    // Enfant sans compte (fiche ajoutée par un parent)
    sansCompte?: boolean
    estVivant?: boolean
    dateDeces?: string | null
    ficheId?: string
    quartierNaissance?: string | null
    extraitNumero?: string | null
    extraitCommune?: string | null
    extraitAnnee?: string | null
    autreParentNom?: string | null
  }
  activitiesCount?: number
  sansCompte?: boolean
  ficheFusionneeId?: string
}

interface PendingSent {
  id: string
  childNumeroH: string
  parentType: string
  status?: string
  child?: { numeroH: string; prenom: string; nomFamille: string }
}

interface Activity {
  id: string
  parentNumeroH: string
  childNumeroH: string
  fromNumeroH: string
  toNumeroH: string
  type: string
  content?: string
  mediaUrl?: string
  fromName?: string
  created_at: string
}

function getToken() {
  return localStorage.getItem('token')
}


type SessionKey = 'avant' | 'paradis' | 'objectif'

// focusNumeroH : ouvre directement la galerie avec cet enfant (clic depuis le Noyau)
export default function Enfants({ inline, focusNumeroH }: { inline?: boolean; focusNumeroH?: string } = {}) {
  const { tr } = useTraduction()
  const [user, setUser] = useState<UserData | null>(null)
  const [children, setChildren] = useState<ChildLink[]>([])
  const [loading, setLoading] = useState(true)
  const [showAddForm, setShowAddForm] = useState(false)
  const [showPersonModal, setShowPersonModal] = useState(false)
  // « + Ajouter » : enfant sans compte (bébé, mineur, décédé) ou enfant qui a déjà un compte
  const [choixAjout, setChoixAjout] = useState(false)
  const [ajoutSansCompte, setAjoutSansCompte] = useState(false)
  const [newLink, setNewLink] = useState({
    codeLiaison: '',
    childNumeroH: '',
    numeroMaternite: '',
    parentType: 'pere' as 'pere' | 'mere'
  })
  const [pendingSent, setPendingSent] = useState<PendingSent[]>([])
  const [selectedChild, setSelectedChild] = useState<ChildLink | null>(null)
  const [activities, setActivities] = useState<Activity[]>([])
  const [newActivityContent, setNewActivityContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [noteAnnee, setNoteAnnee] = useState(() => new Date().getFullYear())
  const [noteRating, setNoteRating] = useState(0)
  const [childRatings, setChildRatings] = useState<Array<{ id: string; annee: number; note: number }>>([])
  const activeTab = 'souvenir' as const
  const [openSection, setOpenSection] = useState<SessionKey | 'notes'>('avant')
  const [mediaByChapter, setMediaByChapter] = useState<Record<SessionKey, Array<{ id: string; type: 'photo' | 'video' | 'audio'; url: string; caption?: string; date: string; from?: string }>>>({
    avant: [],
    paradis: [],
    objectif: []
  })
  const [uploaderSession, setUploaderSession] = useState<SessionKey | null>(null)
  // Offre gratuite de la galerie commune : 5 photos + 2 vidéos
  const [offre, setOffre] = useState<Offre | null>(null)

  void activities

  const loadUser = () => {
    try {
      const sessionData = JSON.parse(localStorage.getItem('session_user') || '{}')
      const u = sessionData.userData || sessionData
      if (u?.numeroH) setUser(u)
      return u
    } catch {
      return null
    }
  }

  const loadMyChildren = async () => {
    const token = getToken()
    if (!token) return
    try {
      const res = await fetch(`${API_BASE}/api/parent-child/my-children`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        setChildren(data.children || [])
      }
    } catch (e) {
      console.error('Erreur chargement mes enfants:', e)
    }
  }

  const loadPendingSent = async () => {
    const token = getToken()
    if (!token) return
    try {
      const res = await fetch(`${API_BASE}/api/parent-child/pending-sent`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        setPendingSent(data.invitations || [])
      }
    } catch (e) {
      console.error('Erreur demandes envoyées:', e)
    }
  }

  const handleLeaveLink = async (linkId: string) => {
    if (!confirm(tr("Quitter cette liaison avec cet enfant ? Vous pourrez relier plus tard."))) return
    setSubmitting(true)
    try {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/parent-child/link/${linkId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      if (data.success) {
        setSelectedChild(null)
        loadMyChildren()
        loadPendingSent()
      } else alert(trHors(data.message || 'Erreur'))
    } catch {
      alert(tr("Erreur réseau"))
    } finally {
      setSubmitting(false)
    }
  }

  const loadActivitiesForChild = async (link: ChildLink) => {
    const token = getToken()
    if (!token || !user) return
    try {
      const res = await fetch(
        `${API_BASE}/api/parent-child/activities?parentNumeroH=${encodeURIComponent(link.parentNumeroH)}&childNumeroH=${encodeURIComponent(link.childNumeroH)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (res.ok) {
        const data = await res.json()
        const list: Activity[] = data.activities || []
        setActivities(list)

        // Reconstruire les médias par chapitre à partir des activités avec mediaUrl
        const chapters: Record<SessionKey, Array<{ id: string; type: 'photo' | 'video' | 'audio'; url: string; caption?: string; date: string; from?: string }>> = {
          avant: [],
          paradis: [],
          objectif: []
        }
        for (const act of list) {
          if (!act.mediaUrl || !act.type || !act.type.startsWith('souvenir_')) continue
          const key = act.type.replace('souvenir_', '') as SessionKey
          if (!chapters[key]) continue
          let mediaType: 'photo' | 'video' | 'audio' = 'photo'
          let caption = act.content
          if (act.content) {
            try {
              const parsed = JSON.parse(act.content)
              mediaType = parsed.mediaType || 'photo'
              caption = parsed.caption || undefined
            } catch {
              mediaType = act.mediaUrl.startsWith('data:video') ? 'video'
                : act.mediaUrl.startsWith('data:audio') ? 'audio'
                : 'photo'
            }
          }
          const displayUrl = act.mediaUrl.startsWith('data:') || act.mediaUrl.startsWith('http')
            ? act.mediaUrl
            : `${API_BASE}${act.mediaUrl}`
          chapters[key].push({
            id: act.id,
            type: mediaType,
            url: displayUrl,
            caption: caption || undefined,
            date: act.created_at,
            from: act.fromNumeroH
          })
        }
        setMediaByChapter(chapters)
        fetch(`${API_BASE}/api/parent-child/gallery-offer?parentNumeroH=${encodeURIComponent(link.parentNumeroH)}&childNumeroH=${encodeURIComponent(link.childNumeroH)}`,
          { headers: { Authorization: `Bearer ${token}` } })
          .then(r => r.json()).then(d => setOffre(d.success ? d.offre : null)).catch(() => setOffre(null))
      }
    } catch (e) {
      console.error('Erreur chargement activités:', e)
    }
  }

  const loadRatingsForChild = async (link: ChildLink) => {
    const token = getToken()
    if (!token) return
    try {
      const res = await fetch(
        `${API_BASE}/api/parent-child/ratings?parentNumeroH=${encodeURIComponent(link.parentNumeroH)}&childNumeroH=${encodeURIComponent(link.childNumeroH)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (res.ok) {
        const data = await res.json()
        setChildRatings((data.ratings || []).map((r: { id: string; annee: number; note: number }) => ({ id: r.id, annee: r.annee, note: r.note })))
      }
    } catch (e) {
      console.error('Erreur chargement notes:', e)
    }
  }

  useEffect(() => {
    const u = loadUser()
    if (u?.numeroH) {
      setLoading(false)
      loadMyChildren()
      loadPendingSent()
    } else {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!focusNumeroH || !children.length) return
    const match = children.find(c => c.childNumeroH === focusNumeroH)
    if (match && selectedChild?.id !== match.id) setSelectedChild(match)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [focusNumeroH, children])

  useEffect(() => {
    if (selectedChild) {
      loadActivitiesForChild(selectedChild)
      loadRatingsForChild(selectedChild)
    } else {
      setActivities([])
      setChildRatings([])
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [selectedChild?.id])

  const handleAddLink = async () => {
    if (!newLink.childNumeroH.trim()) {
      alert(tr("Le NumeroH de l'enfant est obligatoire."))
      return
    }
    setSubmitting(true)
    try {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/parent-child/link`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          codeLiaison: newLink.codeLiaison.trim() || undefined,
          childNumeroH: newLink.childNumeroH.trim(),
          numeroMaternite: newLink.numeroMaternite.trim() || undefined,
          parentType: newLink.parentType
        })
      })
      const data = await res.json()
      if (data.success) {
        setNewLink({ codeLiaison: '', childNumeroH: '', numeroMaternite: '', parentType: 'pere' })
        setShowAddForm(false)
        loadMyChildren()
        loadPendingSent()
      } else {
        alert(trHors(data.message || 'Erreur lors de l\'ajout du lien'))
      }
    } catch {
      alert(tr("Erreur réseau"))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleAddActivity() {
    if (!selectedChild || !newActivityContent.trim() || !user) return
    setSubmitting(true)
    try {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/parent-child/activity`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          parentNumeroH: selectedChild.parentNumeroH,
          childNumeroH: selectedChild.childNumeroH,
          toNumeroH: selectedChild.childNumeroH,
          type: 'message',
          content: newActivityContent.trim()
        })
      })
      const data = await res.json()
      if (data.success) {
        setNewActivityContent('')
        loadActivitiesForChild(selectedChild)
      } else {
        alert(trHors(data.message || 'Erreur'))
      }
    } catch {
      alert(tr("Erreur réseau"))
    } finally {
      setSubmitting(false)
    }
  }
  void handleAddActivity

  const handleAddMedia = (mediaData: { type: 'photo' | 'video' | 'audio'; url: string; caption?: string }) => {
    if (!uploaderSession || !selectedChild || !user) return
    const session = uploaderSession
    const optimistic = {
      id: Date.now().toString(),
      type: mediaData.type,
      url: mediaData.url,
      caption: mediaData.caption,
      date: new Date().toISOString()
    }
    setMediaByChapter((prev) => ({
      ...prev,
      [session]: [...prev[session], optimistic]
    }))

    // Échec : la photo est retirée de l'écran et l'utilisateur est prévenu (jamais de faux succès)
    const annuler = (data?: { code?: string; message?: string }) => {
      setMediaByChapter((prev) => ({ ...prev, [session]: (prev[session] || []).filter((m) => m.id !== optimistic.id) }))
      avertirOffre(data, "Le souvenir n'a pas été enregistré. Vérifiez votre connexion et réessayez.")
    }

    const persist = async () => {
      try {
        const token = getToken()
        if (!token) { annuler(); return }
        const toNumeroH =
          user.numeroH === selectedChild.parentNumeroH ? selectedChild.childNumeroH : selectedChild.parentNumeroH
        const response = await fetch(mediaData.url)
        const blob = await response.blob()
        const ext = mediaData.type === 'photo' ? 'jpg' : mediaData.type === 'video' ? 'webm' : 'ogg'
        const file = new File([blob], `media.${ext}`, { type: blob.type })
        const formData = new FormData()
        const fieldName = mediaData.type === 'photo' ? 'image' : mediaData.type === 'video' ? 'video' : 'audio'
        formData.append(fieldName, file)
        await ajouterDureeVideo(formData, blob)
        formData.append('parentNumeroH', selectedChild.parentNumeroH)
        formData.append('childNumeroH', selectedChild.childNumeroH)
        formData.append('toNumeroH', toNumeroH)
        formData.append('type', `souvenir_${session}`)
        formData.append('content', JSON.stringify({ caption: mediaData.caption || '', mediaType: mediaData.type }))
        const res = await fetch(`${API_BASE}/api/parent-child/activity/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData
        })
        const data = await res.json()
        if (!data.success) {
          console.error('Erreur sauvegarde média enfant:', data)
          annuler(data)
        } else {
          await loadActivitiesForChild(selectedChild)
        }
      } catch (e) {
        console.error('Erreur réseau sauvegarde média enfant:', e)
        annuler()
      }
    }

    void persist()
    setUploaderSession(null)
  }

  // Retirer un de ses souvenirs : sa place dans l'offre gratuite est libérée
  const supprimerSouvenir = async (id: string) => {
    if (!selectedChild || !confirm(tr("Supprimer ce souvenir ? C'est définitif."))) return
    try {
      const res = await fetch(`${API_BASE}/api/parent-child/activity/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` }
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) alert(trHors(data.message || "La suppression n'a pas été enregistrée."))
    } catch {
      alert(tr("La suppression n'a pas été enregistrée : vérifiez votre connexion."))
    }
    await loadActivitiesForChild(selectedChild)
  }

  const handleAddNote = async () => {
    if (!selectedChild || !user) return
    if (noteRating < 1 || noteRating > 5) {
      alert(tr("Veuillez choisir une note entre 1 et 5 étoiles."))
      return
    }
    setSubmitting(true)
    try {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/parent-child/ratings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          childNumeroH: selectedChild.childNumeroH,
          annee: noteAnnee,
          note: noteRating
        })
      })
      const data = await res.json()
      if (data.success) {
        setNoteRating(0)
        loadRatingsForChild(selectedChild)
      } else {
        const msg = res.status === 404 && data.message === 'Route non trouvée'
          ? 'Service des notes indisponible pour le moment. Réessayez plus tard.'
          : (data.message || 'Erreur')
        alert(msg)
      }
    } catch {
      alert(tr("Connexion impossible. Vérifiez votre connexion internet, puis réessayez."))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="relative max-w-7xl mx-auto px-4 py-8 flex justify-center">
        {!inline && <BoutonRetour forme="sombre" className="absolute top-3 left-2" />}
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600" />
      </div>
    )
  }

  const userIsAdmin = isAdmin(user)
  const adminDemoChild: ChildLink | null = (userIsAdmin && children.length === 0)
    ? {
        id: 'admin-demo',
        parentNumeroH: user?.numeroH || '',
        childNumeroH: 'DEMO',
        codeLiaison: '',
        parentType: 'pere',
        child: { numeroH: 'DEMO', prenom: 'Aperçu', nomFamille: 'Démo Admin', genre: 'HOMME' }
      }
    : null
  const activeChild = selectedChild || adminDemoChild
  // Ouvert depuis le Noyau sur un enfant précis : on affiche directement sa galerie
  const focused = !!focusNumeroH && selectedChild?.childNumeroH === focusNumeroH

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">

      <div className={`bg-white rounded-xl shadow-sm border border-slate-200 px-5 py-3 mb-4 flex items-center justify-between gap-3 flex-wrap ${focused ? 'hidden' : ''}`}>
        <div className="flex items-center gap-1">
          {!inline && <BoutonRetour forme="sombre" secours="/famille" className="-ml-3" />}
          <h2 className="text-lg font-bold text-slate-800">{tr("🧒 Mes Enfants")}</h2>
        </div>
        <button
          onClick={() => { if (showAddForm) setShowAddForm(false); else setChoixAjout(true) }}
          className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg transition-colors text-sm"
        >
          {showAddForm ? tr("✕ Annuler") : tr("+ Ajouter")}
        </button>
      </div>

      {!focused && <DemandesFichesEnfants onChange={loadMyChildren} />}

      {choixAjout && (
        <div className="fixed inset-0 z-[110] bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setChoixAjout(false)}>
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-800">{tr("Ajouter un enfant")}</h3>
            <button type="button" onClick={() => { setChoixAjout(false); setAjoutSansCompte(true) }}
              className="w-full text-left p-4 rounded-xl border-2 border-emerald-200 bg-emerald-50 hover:border-emerald-400">
              <p className="font-bold text-emerald-800">{tr("👶 Mon enfant n'a pas de compte")}</p>
              <p className="text-xs text-emerald-700 mt-0.5">{tr("Bébé, enfant mineur ou enfant décédé : prénom, photo… il apparaît tout de suite dans votre arbre.")}</p>
            </button>
            <button type="button" onClick={() => { setChoixAjout(false); setShowAddForm(true) }}
              className="w-full text-left p-4 rounded-xl border-2 border-slate-200 hover:border-slate-400">
              <p className="font-bold text-slate-800">{tr("🔗 Mon enfant a déjà un compte Moftal")}</p>
              <p className="text-xs text-slate-500 mt-0.5">{tr("Avec son NuméroH, son téléphone ou son e-mail. Il confirme le lien.")}</p>
            </button>
            <button type="button" onClick={() => setChoixAjout(false)} className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-semibold">{tr("Annuler")}</button>
          </div>
        </div>
      )}

      {ajoutSansCompte && (
        <AjouterEnfantModal
          user={user}
          onClose={() => setAjoutSansCompte(false)}
          onSaved={(m) => { setAjoutSansCompte(false); alert(m); loadMyChildren() }}
        />
      )}

      {showPersonModal && (
        <AddPersonModal
          title={tr("Trouver l'enfant")}
          myNumeroH={user?.numeroH}
          myPrenom={user?.prenom}
          myNom={user?.nomFamille}
          onSelect={(numeroH) => {
            setNewLink(prev => ({ ...prev, childNumeroH: numeroH }))
            setShowPersonModal(false)
          }}
          onClose={() => setShowPersonModal(false)}
        />
      )}

      {showAddForm && (
        <div className="bg-green-50 rounded-xl border border-green-200 p-6 mb-6">
          <h3 className="text-lg font-semibold text-slate-800 mb-4">{tr("Lier un enfant qui a un compte Moftal")}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                {tr("NuméroH, téléphone ou e-mail de l'enfant")}{" "}<span className="text-red-500">*</span>
              </label>
              <div className="flex gap-2 items-start">
                <ChampPersonne
                  className="flex-1 min-w-0"
                  value={newLink.childNumeroH}
                  onChange={(numeroH) => setNewLink(prev => ({ ...prev, childNumeroH: numeroH }))}
                  onPasDeCompte={() => { setShowAddForm(false); setAjoutSansCompte(true) }}
                />
                <button
                  type="button"
                  onClick={() => setShowPersonModal(true)}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold whitespace-nowrap"
                >
                  {tr("➕ Chercher")}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                {tr("Votre code de liaison (optionnel)")}
              </label>
              <input
                type="text"
                value={newLink.codeLiaison}
                onChange={(e) => setNewLink({ ...newLink, codeLiaison: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500"
                placeholder={tr("Ex: FAMILLE2024")}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                {tr("Numéro reçu à la maternité (optionnel)")}
              </label>
              <input
                type="text"
                value={newLink.numeroMaternite}
                onChange={(e) => setNewLink({ ...newLink, numeroMaternite: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500"
                placeholder={tr("Numéro maternité")}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">{tr("Vous êtes (optionnel)")}</label>
              <select
                value={newLink.parentType}
                onChange={(e) => setNewLink({ ...newLink, parentType: e.target.value as 'pere' | 'mere' })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500"
              >
                <option value="pere">{tr("👨 Père")}</option>
                <option value="mere">{tr("👩 Mère")}</option>
              </select>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              onClick={handleAddLink}
              disabled={submitting}
              className="px-6 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-medium rounded-lg"
            >
              {submitting ? tr("Enregistrement...") : tr("✓ Lier cet enfant")}
            </button>
            <button
              onClick={() => setShowAddForm(false)}
              className="px-6 py-2 bg-gray-600 hover:bg-gray-700 text-white font-medium rounded-lg"
            >
              {tr("Annuler")}
            </button>
          </div>
        </div>
      )}

      {pendingSent.length > 0 && (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-4 mb-4">
          <h3 className="text-sm font-bold text-amber-800 mb-3">{tr("📤 Demandes envoyées")}</h3>
          <div className="space-y-3">
            {pendingSent.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between bg-white rounded-lg p-4 border border-amber-200">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">🧒</span>
                  <div>
                    <p className="font-semibold text-slate-800">
                      {inv.child ? `${inv.child.prenom} ${inv.child.nomFamille}` : inv.childNumeroH}
                    </p>
                    <p className="text-sm text-slate-500">{getNumeroHForDisplay(inv.childNumeroH, false)}</p>
                    <p className="text-sm mt-1">
                      {inv.status === 'rejected' ? (
                        <span className="text-red-600 font-medium">{tr("❌ Refusé - Désolé")}</span>
                      ) : (
                        <span className="text-amber-600">{tr("⏳ En attente")}</span>
                      )}
                    </p>
                  </div>
                </div>
                {inv.status !== 'rejected' && (
                  <button
                    onClick={() => handleLeaveLink(inv.id)}
                    disabled={submitting}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium rounded-lg text-sm"
                  >
                    {tr("Annuler la demande")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {children.length > 0 && !focused && (
        <div className="mb-4 flex items-center gap-2 text-slate-600 text-sm">
          <span className="font-medium">{tr(children.length > 1 ? "{n} enfants liés" : "{n} enfant lié", { n: children.length })}</span>
        </div>
      )}

      {children.length === 0 && !showAddForm && !userIsAdmin ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <p className="text-slate-500 mb-4">{tr("Aucun enfant pour l'instant. Ajoutez vos enfants, même un bébé ou un enfant qui n'a pas de compte.")}</p>
          <button
            onClick={() => setChoixAjout(true)}
            className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg"
          >
            {tr("+ Ajouter votre premier enfant")}
          </button>
        </div>
      ) : (
        <>
        {adminDemoChild && (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
            <span className="text-2xl leading-none">👑</span>
            <div>
              <p className="font-semibold text-amber-800 text-sm">{tr("Mode administrateur — aperçu de la page")}</p>
              <p className="text-xs text-amber-700 mt-1">{tr("Aucun enfant lié. Vous voyez l'interface telle que vos clients la verront une fois liés à leurs enfants.")}</p>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Liste des enfants */}
          <div className={`lg:col-span-1 space-y-3 ${focused ? 'hidden' : ''}`}>
            {children.map((link) => (
              <div
                key={link.id}
                className={`rounded-xl border-2 p-4 transition-all ${
                  selectedChild?.id === link.id
                    ? 'border-green-600 bg-green-50'
                    : 'border-slate-200 bg-white hover:border-green-300'
                }`}
              >
                <button
                  onClick={() => setSelectedChild(link)}
                  className="w-full text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-green-400 to-emerald-600 flex items-center justify-center text-2xl overflow-hidden flex-shrink-0">
                      {link.child?.photo
                        ? <img src={link.child.photo} alt="" className="w-full h-full object-cover" />
                        : (link.child?.genre === 'FEMME' ? '👧' : '👦')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-slate-800">
                        {link.child ? `${link.child.prenom} ${link.child.nomFamille}` : link.childNumeroH}
                        {link.child?.estVivant === false && <span className="ml-1 text-slate-400" title={tr("Décédé(e)")}>🕊️</span>}
                      </p>
                      {link.sansCompte
                        ? <p className="text-xs"><span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">{tr("Sans compte")}</span>{link.child?.dateNaissance && <span className="ml-1 text-slate-400">né·e en {link.child.dateNaissance.slice(0, 4)}</span>}</p>
                        : <p className="text-sm text-slate-500">{getNumeroHForDisplay(link.childNumeroH, false)}</p>}
                      {link.numeroMaternite && (
                        <p className="text-xs text-slate-400">{tr("Maternité:")}{" "}{link.numeroMaternite}</p>
                      )}
                    </div>
                  </div>
                </button>
                {link.sansCompte && link.child?.ficheId ? (
                  <FicheEnfantActions
                    fiche={{ ...link.child, ficheId: link.child.ficheId }}
                    user={user}
                    onChange={loadMyChildren}
                  />
                ) : (
                  <div className="mt-2 flex items-center justify-end gap-3 flex-wrap">
                    {link.child?.estVivant !== false && <BoutonEcrire className="mr-auto" numeroH={link.childNumeroH} nom={link.child ? `${link.child.prenom} ${link.child.nomFamille}` : ''} />}
                    {link.ficheFusionneeId && <AnnulerFusionFiche ficheId={link.ficheFusionneeId} onChange={loadMyChildren} />}
                    <button
                      onClick={() => handleLeaveLink(link.id)}
                      disabled={submitting}
                      className="text-sm text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      {tr("Quitter la liaison")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Détail enfant sélectionné */}
          <div className={focused ? 'lg:col-span-3' : 'lg:col-span-2'}>
            {(selectedChild || adminDemoChild) ? (
              <>
                {(() => {
                  const childName = activeChild!.child
                    ? `${activeChild!.child.prenom} ${activeChild!.child.nomFamille}`
                    : activeChild!.childNumeroH
                  return (
                    <>
                      {/* Bannière */}
                      <div className="bg-gradient-to-r from-green-500 to-emerald-600 rounded-xl px-5 py-3 text-white mb-4 flex items-center gap-3">
                        <span className="text-xl">🧒</span>
                        <span className="font-bold text-base">{childName}</span>
                      </div>

                      {/* Carte principale */}
                      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                        {/* Contenu : Souvenir (4 tuiles) */}
                        {activeTab === 'souvenir' && (() => {
                          type TileKey = SessionKey | 'notes'
                          const tiles: Array<{
                            key: TileKey
                            icon: string
                            label: string
                            desc: string
                            activeBg: string
                            activeText: string
                            dotColor: string
                            badgeCount?: number
                          }> = [
                            { key: 'avant',    icon: '👤', label: 'Ma vie avant toi', desc: 'mon histoire',      activeBg: 'bg-green-700',   activeText: 'text-green-700',   dotColor: 'bg-green-700',   badgeCount: mediaByChapter.avant.length },
                            { key: 'paradis',  icon: '💕', label: 'Mon paradis',      desc: 'dans tes mains',   activeBg: 'bg-teal-500',    activeText: 'text-teal-500',    dotColor: 'bg-teal-500',    badgeCount: mediaByChapter.paradis.length },
                            { key: 'objectif', icon: '🎯', label: 'Notre objectif',   desc: 'pour demain',      activeBg: 'bg-emerald-600', activeText: 'text-emerald-600', dotColor: 'bg-emerald-600', badgeCount: mediaByChapter.objectif.length },
                            { key: 'notes',    icon: '⭐', label: 'Notes reçues',     desc: 'de mes parents',   activeBg: 'bg-amber-500',   activeText: 'text-amber-600',   dotColor: 'bg-amber-500',   badgeCount: childRatings.length }
                          ]
                          const active = tiles.find(t => t.key === openSection)!
                          return (
                            <div>
                              {/* 4 tuiles navigation — une seule ligne compacte, y compris sur mobile */}
                              <div className="grid grid-cols-4 gap-0 border-b border-slate-100">
                                {tiles.map((tile) => {
                                  const isActive = openSection === tile.key
                                  return (
                                    <button
                                      key={tile.key}
                                      type="button"
                                      onClick={() => setOpenSection(tile.key)}
                                      className={`relative flex flex-col items-center gap-1 py-2.5 px-1 transition-all duration-200 border-r last:border-r-0 border-slate-100 ${isActive ? 'bg-white' : 'bg-slate-50 hover:bg-white'}`}
                                    >
                                      {isActive && (
                                        <span className={`absolute top-0 left-0 right-0 h-0.5 ${tile.dotColor} rounded-b`} />
                                      )}
                                      <div className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-base sm:text-lg transition-all duration-200 ${isActive ? `${tile.activeBg} shadow` : 'bg-slate-100'}`}>
                                        {tile.icon}
                                        {(tile.badgeCount ?? 0) > 0 && (
                                          <span className={`absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${isActive ? `${tile.activeBg} text-white ring-2 ring-white` : 'bg-slate-300 text-slate-700 ring-2 ring-slate-50'}`}>
                                            {tile.badgeCount}
                                          </span>
                                        )}
                                      </div>
                                      <p className={`text-[10px] sm:text-[11px] font-extrabold leading-tight text-center line-clamp-2 break-words w-full transition-colors ${isActive ? tile.activeText : 'text-slate-700'}`}>{tr(tile.label)}</p>
                                    </button>
                                  )
                                })}
                              </div>

                              {/* Zone de contenu */}
                              <div className="p-6">
                                {openSection !== 'notes' ? (
                                  <>
                                    <div className="flex flex-wrap items-center justify-between mb-4 gap-3">
                                      <div className="flex items-center gap-3">
                                        <span className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl ${active.activeBg} text-white`}>{active.icon}</span>
                                        <div>
                                          <h4 className="text-base font-bold text-slate-800">{tr(active.label)}</h4>
                                          <p className="text-xs text-slate-500">{tr(active.desc)}</p>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setUploaderSession(openSection as SessionKey)}
                                        className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg text-sm"
                                      >
                                        {tr("📷 Ajouter")}
                                      </button>
                                    </div>
                                    <OffreGalerie offre={offre} className="mb-4" />
                                    {mediaByChapter[openSection as SessionKey].length === 0 ? (
                                      <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                                        <p className="text-slate-500 text-sm mb-3">{tr("Aucun média dans cette section")}</p>
                                        <button
                                          type="button"
                                          onClick={() => setUploaderSession(openSection as SessionKey)}
                                          className="px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg text-sm"
                                        >
                                          {tr("🚀 Commencer à partager")}
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                        {mediaByChapter[openSection as SessionKey].map((m) => (
                                          <div key={m.id} className="relative bg-white rounded-lg border border-slate-200 overflow-hidden">
                                            {m.from && m.from === user?.numeroH && (
                                              <button type="button" onClick={() => supprimerSouvenir(m.id)} aria-label={tr("Supprimer")}
                                                className="absolute top-1.5 right-1.5 z-10 w-8 h-8 rounded-full bg-black/55 text-white text-sm">🗑</button>
                                            )}
                                            {m.type === 'photo' && <img src={m.url} alt="" className="w-full h-40 object-cover" />}
                                            {m.type === 'video' && <video src={m.url} controls className="w-full h-40 bg-black" />}
                                            {m.type === 'audio' && <div className="w-full h-24 bg-slate-200 flex items-center justify-center"><span className="text-3xl">🎵</span></div>}
                                            {m.caption && <p className="p-2 text-sm text-slate-600">{m.caption}</p>}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  /* Section Notes */
                                  <>
                                    <div className="flex items-center gap-3 mb-5">
                                      <span className="w-10 h-10 rounded-xl flex items-center justify-center text-xl bg-amber-500 text-white">⭐</span>
                                      <div>
                                        <h4 className="text-base font-bold text-slate-800">{tr("Notes reçues")}</h4>
                                        <p className="text-xs text-slate-500">{tr("de mes parents")}</p>
                                      </div>
                                    </div>

                                    {/* Formulaire ajout note */}
                                    <div className="bg-amber-50 rounded-xl border border-amber-200 overflow-hidden mb-5">
                                      <table className="min-w-full text-sm">
                                        <thead className="bg-amber-100 text-amber-900">
                                          <tr>
                                            <th className="px-4 py-3 text-left font-semibold">{tr("Année")}</th>
                                            <th className="px-4 py-3 text-left font-semibold">{tr("Note")}</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          <tr className="bg-white">
                                            <td className="px-4 py-3">
                                              <input
                                                type="number"
                                                value={noteAnnee}
                                                onChange={(e) => setNoteAnnee(parseInt(e.target.value, 10) || new Date().getFullYear())}
                                                min={2000}
                                                max={2030}
                                                className="min-w-[140px] w-36 px-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:ring-2 focus:ring-amber-500"
                                              />
                                            </td>
                                            <td className="px-4 py-3">
                                              <div className="flex flex-wrap gap-0.5 items-center">
                                                {[1, 2, 3, 4, 5].map((star) => (
                                                  <button
                                                    key={star}
                                                    type="button"
                                                    className={`text-2xl transition-colors ${noteRating >= star ? 'text-amber-400' : 'text-slate-300 hover:text-slate-400'}`}
                                                    onClick={() => setNoteRating(star)}
                                                    aria-label={tr("{n} étoile(s)", { n: star })}
                                                  >
                                                    ★
                                                  </button>
                                                ))}
                                              </div>
                                            </td>
                                          </tr>
                                        </tbody>
                                      </table>
                                      <div className="px-4 py-3 border-t border-amber-100 bg-amber-50/80">
                                        <button
                                          onClick={handleAddNote}
                                          disabled={submitting || noteRating < 1}
                                          className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-medium rounded-lg text-sm"
                                        >
                                          {submitting ? tr("Envoi…") : tr("✓ Ajouter la note")}
                                        </button>
                                      </div>
                                    </div>

                                    {/* Tableau des notes */}
                                    <div className="overflow-x-auto rounded-xl border-2 border-slate-300 bg-white shadow-sm">
                                      <table className="min-w-full text-sm" aria-label={tr("Notes")}>
                                        <thead className="bg-slate-200 text-slate-800 border-b-2 border-slate-300">
                                          <tr>
                                            <th scope="col" className="px-4 py-3 text-left font-semibold">{tr("Année")}</th>
                                            <th scope="col" className="px-4 py-3 text-left font-semibold">{tr("Note")}</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200">
                                          {childRatings.length === 0 ? (
                                            <tr>
                                              <td colSpan={2} className="px-4 py-8 text-center text-slate-500 bg-slate-50 text-sm">
                                                {tr("Aucune note. Renseignez une année et une note ci-dessus puis cliquez sur « Ajouter la note ».")}
                                              </td>
                                            </tr>
                                          ) : (
                                            childRatings.map((r) => (
                                              <tr key={r.id} className="bg-white hover:bg-slate-50 transition-colors">
                                                <td className="px-4 py-3 text-slate-700">{r.annee}</td>
                                                <td className="px-4 py-3">
                                                  <span className="flex items-center gap-0.5" title={`${r.note}/5`}>
                                                    {[1, 2, 3, 4, 5].map((s) => (
                                                      <span key={s} className={r.note >= s ? 'text-amber-400' : 'text-slate-300'}>★</span>
                                                    ))}
                                                    <span className="ml-1 text-slate-600 text-xs">{r.note}/5</span>
                                                  </span>
                                                </td>
                                              </tr>
                                            ))
                                          )}
                                        </tbody>
                                      </table>
                                      <div className="px-4 py-2 bg-slate-100 border-t border-slate-200 text-xs font-medium text-slate-600 rounded-b-xl flex flex-wrap items-center justify-between gap-2">
                                        <span>{tr("Tableau")}{" "}<strong>{tr("Notes")}</strong> — {tr(childRatings.length !== 1 ? "{n} notes" : "{n} note", { n: childRatings.length })}</span>
                                        {childRatings.length > 0 && (
                                          <span className="bg-purple-50 text-purple-800 px-3 py-1 rounded-lg font-semibold">
                                            {tr("Note moyenne :")}{" "}{(childRatings.reduce((s, r) => s + r.note, 0) / childRatings.length).toFixed(1)}/5 ★
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                          )
                        })()}

                      </div>
                    </>
                  )
                })()}

                {/* Modal MediaUploader */}
                {uploaderSession && (
                  <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setUploaderSession(null)}>
                    <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-between items-center p-4 border-b">
                        <h3 className="text-xl font-semibold text-slate-800">{tr("📷 Ajouter un média")}</h3>
                        <button type="button" className="text-slate-500 hover:text-slate-700 text-2xl" onClick={() => setUploaderSession(null)}>✕</button>
                      </div>
                      <div className="p-4">
                        <MediaUploader onClose={() => setUploaderSession(null)} onUpload={handleAddMedia} />
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-12 text-center">
                <div className="text-5xl mb-4">🧒</div>
                <p className="text-slate-700 font-medium mb-2">{tr("Sélectionnez un enfant")}</p>
                <p className="text-slate-500 text-sm">{tr("Cliquez sur un enfant dans la liste à gauche pour afficher et gérer les activités partagées avec lui ou elle.")}</p>
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </div>
  )
}
