import { trHors, localeDate } from "../../i18n/traduction";
import { BoutonEcrire } from '../../components/AvatarPersonne'
import { useTraduction } from "../../i18n/traduction";
import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react'
import { getPhotoUrl, getSessionUser, isAdmin } from '../../utils/auth'
import { AudioRecorder } from '../../components/AudioRecorder'
import { VideoRecorder } from '../../components/VideoRecorder'
import AjouterEnfantModal from '../../components/AjouterEnfantModal'
import type { LienEnfant, LienParent } from '../../types/arbre'
import BoutonRetour from '../../components/BoutonRetour'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

// Galeries partagées (même modèle que la galerie Enfants), ouvertes au clic sur une personne
const ParentsGallery    = lazy(() => import('./Parents'))
const EnfantsGallery    = lazy(() => import('./Enfants'))
const PartenaireGallery = lazy(() => import('./Partenaire'))
// Ma galerie personnelle 🔒 : visible uniquement par moi (carte « Moi »)
const GaleriePersonnelle = lazy(() => import('../../components/GaleriePersonnelle'))
// Mes notes personnelles 🔒 : à faire / à ne jamais faire, visibles uniquement par moi
const NotesPersonnelles = lazy(() => import('../../components/NotesPersonnelles'))

type GalleryKind = 'parent' | 'enfant' | 'conjoint'
interface OpenGallery { kind: GalleryKind; member: Member | null }

// Accord au singulier tant qu'il n'y a qu'une personne
const plural = (n: number, one: string, many: string) => (n > 1 ? `${many} (${n})` : one)

function getToken() {
  return localStorage.getItem('token')
}

interface Member {
  numeroH: string
  prenom: string
  nomFamille: string
  photo?: string | null
  genre?: string
  type?: string
  dateDeces?: string | null
}

interface LivreEntry {
  id: string
  type: 'texte' | 'audio' | 'video'
  title?: string | null
  content: string
  visibility: 'visible' | 'scelle'
  createdAt: string
}

interface NoyauData {
  exists: boolean
  isFounder?: boolean
  founder?: Member
  wives?: Member[]
  children?: Member[]
  status?: 'actif' | 'archive'
  entries?: LivreEntry[]
}

type TabKey = 'mine' | 'pere' | 'mere'

const EMPTY: NoyauData = { exists: false }

const DEMO_ENTRIES: LivreEntry[] = [
  {
    id: 'demo-entry-1',
    type: 'texte',
    title: 'Message pour mes enfants',
    content: "Ceci est un exemple de message que vous pourrez écrire pour votre famille : vos conseils, votre histoire, vos valeurs... Il sera visible par les membres de votre noyau dès aujourd'hui.",
    visibility: 'visible',
    createdAt: new Date().toISOString()
  },
  {
    id: 'demo-entry-2',
    type: 'texte',
    title: 'Un message scellé',
    content: "Ce type de message reste caché tant que vous êtes en vie, puis il est révélé automatiquement à vos enfants après votre décès.",
    visibility: 'scelle',
    createdAt: new Date().toISOString()
  }
]

function buildDemoData(user: ReturnType<typeof getSessionUser>, entries: LivreEntry[]): NoyauData {
  const founder: Member = {
    numeroH: user?.numeroH || 'DEMO-0',
    prenom: user?.prenom || 'Vous',
    nomFamille: user?.nomFamille || '',
    photo: user?.photo || null,
    genre: user?.genre || 'HOMME',
    type: 'vivant'
  }
  return {
    exists: true,
    isFounder: true,
    founder,
    wives: [
      { numeroH: 'DEMO-EPOUSE-1', prenom: 'Mariama', nomFamille: founder.nomFamille, genre: 'FEMME', type: 'vivant' },
      { numeroH: 'DEMO-EPOUSE-2', prenom: 'Aïssatou', nomFamille: founder.nomFamille, genre: 'FEMME', type: 'vivant' }
    ],
    children: [
      { numeroH: 'DEMO-ENFANT-1', prenom: 'Ibrahima', nomFamille: founder.nomFamille, genre: 'HOMME', type: 'vivant' },
      { numeroH: 'DEMO-ENFANT-2', prenom: 'Fatoumata', nomFamille: founder.nomFamille, genre: 'FEMME', type: 'vivant' },
      { numeroH: 'DEMO-ENFANT-3', prenom: 'Mamadou', nomFamille: founder.nomFamille, genre: 'HOMME', type: 'vivant' }
    ],
    status: 'actif',
    entries
  }
}

async function fetchNoyau(path: string): Promise<NoyauData> {
  try {
    const res = await fetch(`${API_BASE}/api/family-core/${path}`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    })
    const data = await res.json()
    if (!data.success) return EMPTY
    return data
  } catch {
    return EMPTY
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

function MemberAvatar({ member, size = 'md' }: { member: Member; size?: 'sm' | 'md' | 'lg' }) {
  const { tr } = useTraduction()
  const sizeClasses = { sm: 'w-10 h-10 text-lg', md: 'w-14 h-14 text-2xl', lg: 'w-20 h-20 text-3xl' }
  const photoUrl = getPhotoUrl(member.photo)
  const emoji = member.genre === 'FEMME' ? '👩' : member.genre === 'HOMME' ? '👨' : '🧑'
  return (
    <div className={`relative ${sizeClasses[size]} rounded-full overflow-hidden bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center ring-2 ring-emerald-200 dark:ring-emerald-800 flex-shrink-0`}>
      {photoUrl ? (
        <img src={photoUrl} alt={member.prenom} className="w-full h-full object-cover" />
      ) : (
        <span>{emoji}</span>
      )}
      {member.type === 'defunt' && (
        <span className="absolute -bottom-0.5 -right-0.5 text-xs bg-white dark:bg-gray-800 rounded-full p-0.5" title={tr("Défunt(e)")}>🕊️</span>
      )}
    </div>
  )
}

function MemberCard({ member, badge, onOpen }: { member: Member; badge?: string; onOpen?: () => void }) {
  const { tr } = useTraduction()
  const body = (
    <>
      <MemberAvatar member={member} />
      <div className="min-w-0 flex-1 text-left">
        <p className="font-semibold text-gray-900 dark:text-white truncate">{member.prenom} {member.nomFamille}</p>
        {member.type === 'defunt' && <p className="text-xs text-gray-400">{tr("Défunt(e)")}</p>}
        {badge && <p className="text-xs text-amber-600">{tr(badge)}</p>}
        {onOpen && <p className="text-xs font-semibold text-emerald-600">{tr("📷 Voir notre galerie")}</p>}
      </div>
      {onOpen && <span className="text-2xl text-emerald-500 flex-shrink-0">›</span>}
    </>
  )
  const cls = 'w-full flex items-center gap-3 rounded-xl border border-emerald-100 bg-white dark:bg-gray-800 dark:border-emerald-900/40 p-3 shadow-sm'
  const carte = onOpen ? (
    <button type="button" onClick={onOpen}
      className={`${cls} min-w-0 hover:border-emerald-300 hover:bg-emerald-50/50 active:scale-[0.99] transition-all`}>
      {body}
    </button>
  ) : (
    <div className={`${cls} min-w-0`}>{body}</div>
  )
  // La famille s'écrit directement, sans demande d'ami
  const ecrire = member.type !== 'defunt' && badge !== 'Vous'
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      {carte}
      {ecrire && <BoutonEcrire className="self-end" numeroH={member.numeroH} nom={`${member.prenom} ${member.nomFamille}`} />}
    </div>
  )
}

function GroupHeader({ title, onAdd, addLabel }: { title: string; onAdd?: () => void; addLabel?: string }) {
  const { tr } = useTraduction()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
      <h2 className="text-sm font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">{tr(title)}</h2>
      {onAdd && (
        <button type="button" onClick={onAdd}
          className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50">
          {addLabel ? tr(addLabel) : tr('+ Ajouter')}
        </button>
      )}
    </div>
  )
}

interface LinkedPerson { numeroH: string; prenom: string; nomFamille: string; photo?: string | null; genre?: string }

const toMember = (p: LinkedPerson | null | undefined): Member | null =>
  p?.numeroH ? { numeroH: p.numeroH, prenom: p.prenom, nomFamille: p.nomFamille, photo: p.photo ?? null, genre: p.genre } : null

// Réponse lue champ par champ ; {} si le serveur ne répond pas
interface ReponseLiens {
  parents?: LienParent[]
  children?: LienEnfant[]
  wives?: { wife: LinkedPerson | null; link?: { status?: string } }[]
  partner?: LinkedPerson | null
}

async function fetchJson(path: string): Promise<ReponseLiens> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } })
    return await res.json()
  } catch {
    return {}
  }
}

function EntryCard({
  entry,
  isFounder,
  founderAlive,
  onToggleVisibility,
  onRemove
}: {
  entry: LivreEntry
  isFounder: boolean
  founderAlive: boolean
  onToggleVisibility: () => Promise<void>
  onRemove: () => Promise<void>
}) {
  const { tr } = useTraduction()
  const [busy, setBusy] = useState(false)
  const typeIcon = entry.type === 'audio' ? '🎙️' : entry.type === 'video' ? '🎥' : '📝'
  const date = new Date(entry.createdAt).toLocaleDateString(localeDate(), { day: 'numeric', month: 'long', year: 'numeric' })

  const toggleVisibility = async () => {
    setBusy(true)
    try {
      await onToggleVisibility()
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!confirm(tr("Retirer cette entrée du livre ?"))) return
    setBusy(true)
    try {
      await onRemove()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-emerald-100 dark:border-emerald-900/40 bg-white dark:bg-gray-800 p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="text-xl">{typeIcon}</span>
          <div>
            <p className="font-semibold text-gray-900 dark:text-white">{entry.title ? (entry.id.startsWith('demo-') ? tr(entry.title) : entry.title) : tr('Sans titre')}</p>
            <p className="text-xs text-gray-400">{date}</p>
          </div>
        </div>
        {entry.visibility === 'scelle' && (
          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 whitespace-nowrap">
            {founderAlive ? tr("🔒 Scellé") : tr("🔓 Révélé")}
          </span>
        )}
      </div>

      {entry.type === 'texte' && (
        <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap text-sm">{entry.id.startsWith('demo-') ? tr(entry.content) : entry.content}</p>
      )}
      {entry.type === 'audio' && <audio controls src={entry.content} className="w-full" />}
      {entry.type === 'video' && <video controls src={entry.content} className="w-full rounded-lg max-h-64" />}

      {isFounder && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            disabled={busy}
            onClick={toggleVisibility}
            className="text-xs px-2.5 py-1 rounded-lg border border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 disabled:opacity-50"
          >
            {entry.visibility === 'scelle' ? tr("Rendre visible maintenant") : tr("Sceller jusqu'à mon décès")}
          </button>
          <button
            disabled={busy}
            onClick={remove}
            className="text-xs px-2.5 py-1 rounded-lg border border-red-200 text-red-600 dark:border-red-800 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
          >
            {tr("Retirer")}
          </button>
        </div>
      )}
    </div>
  )
}

function AddEntryModal({ onClose, onSave }: {
  onClose: () => void
  onSave: (payload: { type: 'texte' | 'audio' | 'video'; title: string; content: string; visibility: 'visible' | 'scelle' }) => Promise<{ success: boolean; message?: string }>
}) {
  const { tr } = useTraduction()
  const [type, setType] = useState<'texte' | 'audio' | 'video'>('texte')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [media, setMedia] = useState<string | null>(null)
  const [visibility, setVisibility] = useState<'visible' | 'scelle'>('visible')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleMedia = async (blob: Blob) => {
    const base64 = await blobToBase64(blob)
    setMedia(base64)
  }

  const handleSubmit = async () => {
    const content = type === 'texte' ? text.trim() : media
    if (!content) {
      setError(type === 'texte' ? trHors('Écrivez un message.') : trHors('Enregistrez un audio ou une vidéo.'))
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const result = await onSave({ type, title, content, visibility })
      if (!result.success) {
        setError(trHors(result.message || "Erreur lors de l'enregistrement."))
        return
      }
      onClose()
    } catch {
      setError(tr("Erreur réseau."))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-3">{tr("📖 Ajouter au Livre")}</h3>

        <div className="flex flex-wrap gap-2 mb-4">
          {(['texte', 'audio', 'video'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setType(t)
                setMedia(null)
              }}
              className={`flex-1 py-2 rounded-lg text-sm font-medium border ${
                type === t
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
              }`}
            >
              {t === 'texte' ? tr("📝 Texte") : t === 'audio' ? tr("🎙️ Audio") : tr("🎥 Vidéo")}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={tr("Titre (optionnel)")}
          className="w-full mb-3 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white text-sm"
        />

        {type === 'texte' && (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder={tr("Votre message pour vos enfants...")}
            className="w-full mb-3 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white text-sm resize-none"
          />
        )}
        {type === 'audio' && (
          <div className="mb-3">
            <AudioRecorder onAudioRecorded={handleMedia} maxDuration={30} />
            {media && <audio controls src={media} className="w-full mt-2" />}
          </div>
        )}
        {type === 'video' && (
          <div className="mb-3">
            <VideoRecorder onVideoRecorded={handleMedia} maxDuration={120} />
            {media && <video controls src={media} className="w-full mt-2 rounded-lg max-h-48" />}
          </div>
        )}

        <div className="mb-4">
          <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-2">{tr("Visibilité")}</p>
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="radio" checked={visibility === 'visible'} onChange={() => setVisibility('visible')} className="mt-1" />
              <span>
                <strong>{tr("Partager maintenant")}</strong>{" "}{tr("— visible par les membres du noyau dès aujourd'hui.")}
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="radio" checked={visibility === 'scelle'} onChange={() => setVisibility('scelle')} className="mt-1" />
              <span>
                <strong>{tr("Garder scellé")}</strong>{" "}{tr("— restera caché et sera révélé à mes enfants seulement après mon décès.")}
              </span>
            </label>
          </div>
        </div>

        {error && <p className="text-sm text-red-600 mb-3">{trHors(error)}</p>}

        <div className="flex flex-wrap gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 text-sm font-medium"
          >
            {tr("Annuler")}
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-50"
          >
            {submitting ? tr("Enregistrement...") : tr("Ajouter au livre")}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Noyau() {
  const { tr } = useTraduction()
  const [loading, setLoading] = useState(true)
  // Famille proche (mêmes sources que les galeries → le clic ouvre la bonne galerie)
  const [myParents, setMyParents] = useState<Array<{ member: Member; parentType?: string; status?: string }>>([])
  const [myChildren, setMyChildren] = useState<Array<{ member: Member; status?: string }>>([])
  const [mySpouses, setMySpouses] = useState<Array<{ member: Member; status?: string }>>([])
  const [openGallery, setOpenGallery] = useState<OpenGallery | null>(null)
  const [galeriePerso, setGaleriePerso] = useState(false)
  const [notesPerso, setNotesPerso] = useState(false)
  const [data, setData] = useState<Record<TabKey, NoyauData>>({ mine: EMPTY, pere: EMPTY, mere: EMPTY })
  const [activeTab, setActiveTab] = useState<TabKey | null>(null)
  const [showModal, setShowModal] = useState(false)
  // Ajouter un enfant (même sans compte Moftal : bébé, mineur, décédé)
  const [ajoutEnfant, setAjoutEnfant] = useState(false)
  const [demoEntries, setDemoEntries] = useState<LivreEntry[]>(DEMO_ENTRIES)

  const user = useMemo(() => getSessionUser(), [])

  const isMan = String(user?.genre || '').toUpperCase() === 'HOMME'

  const load = useCallback(async () => {
    setLoading(true)
    const [mine, pere, mere, parentsRes, childrenRes, spouseRes] = await Promise.all([
      fetchNoyau('mine'),
      fetchNoyau('parent/pere'),
      fetchNoyau('parent/mere'),
      fetchJson('/api/parent-child/my-parents'),
      fetchJson('/api/parent-child/my-children'),
      fetchJson(isMan ? '/api/couple/my-wives' : '/api/couple/my-partner')
    ])
    setMyParents((parentsRes.parents || [])
      .map((l) => ({ member: toMember(l.parent), parentType: l.parentType, status: l.status }))
      .filter((x) => x.member))
    setMyChildren((childrenRes.children || [])
      .map((l) => ({ member: toMember(l.child), status: l.status }))
      .filter((x) => x.member))
    setMySpouses(isMan
      ? (spouseRes.wives || []).map((w) => ({ member: toMember(w.wife), status: w.link?.status })).filter((x) => x.member)
      : (spouseRes.partner ? [{ member: toMember(spouseRes.partner) as Member }] : []))
    const next: Record<TabKey, NoyauData> = { mine, pere, mere }
    setData(next)
    setActiveTab((prev) => {
      if (prev && next[prev].exists) return prev
      if (next.mine.exists) return 'mine'
      if (next.pere.exists) return 'pere'
      if (next.mere.exists) return 'mere'
      return null
    })
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const tabs: { key: TabKey; label: string }[] = []
  if (data.mine.exists) tabs.push({ key: 'mine', label: 'Mon Noyau' })
  if (data.pere.exists) tabs.push({ key: 'pere', label: 'Noyau de mon Père' })
  if (data.mere.exists) tabs.push({ key: 'mere', label: 'Noyau de ma Mère' })

  const userIsAdmin = isAdmin(user)
  const isDemo = !activeTab && userIsAdmin
  const isMyNoyau = activeTab === 'mine' || isDemo
  const current = activeTab ? data[activeTab] : (isDemo ? buildDemoData(user, demoEntries) : EMPTY)

  const addEntry = async (payload: { type: 'texte' | 'audio' | 'video'; title: string; content: string; visibility: 'visible' | 'scelle' }) => {
    if (isDemo) {
      const newEntry: LivreEntry = {
        id: `demo-entry-${Date.now()}`,
        type: payload.type,
        title: payload.title?.trim() || null,
        content: payload.content,
        visibility: payload.visibility,
        createdAt: new Date().toISOString()
      }
      setDemoEntries((prev) => [newEntry, ...prev])
      return { success: true }
    }
    try {
      const res = await fetch(`${API_BASE}/api/family-core/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(payload)
      })
      const result = await res.json()
      if (result.success) await load()
      return result
    } catch {
      return { success: false, message: 'Erreur réseau.' }
    }
  }

  const toggleEntryVisibility = async (entry: LivreEntry) => {
    if (isDemo) {
      setDemoEntries((prev) => prev.map((e) => e.id === entry.id ? { ...e, visibility: e.visibility === 'scelle' ? 'visible' : 'scelle' } : e))
      return
    }
    try {
      const res = await fetch(`${API_BASE}/api/family-core/entries/${entry.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ visibility: entry.visibility === 'scelle' ? 'visible' : 'scelle' })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false) {
        alert(trHors(data.message || 'La modification n\'a pas été enregistrée. Réessayez.'))
      }
    } catch {
      alert(tr("La modification n'a pas été enregistrée : vérifiez votre connexion."))
    }
    await load()
  }

  const removeEntry = async (entry: LivreEntry) => {
    if (isDemo) {
      setDemoEntries((prev) => prev.filter((e) => e.id !== entry.id))
      return
    }
    try {
      const res = await fetch(`${API_BASE}/api/family-core/entries/${entry.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false) {
        alert(trHors(data.message || 'La suppression n\'a pas été enregistrée. Réessayez.'))
      }
    } catch {
      alert(tr("La suppression n'a pas été enregistrée : vérifiez votre connexion."))
    }
    await load()
  }

  if (loading) {
    return (
      <div className="relative min-h-screen flex items-center justify-center bg-gradient-to-b from-emerald-50 to-white dark:from-gray-900 dark:to-gray-900">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <p className="text-emerald-600 dark:text-emerald-400 font-medium">{tr("Chargement du noyau familial...")}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 to-white dark:from-gray-900 dark:to-gray-900">
      {ajoutEnfant && (
        <AjouterEnfantModal
          user={user}
          onClose={() => setAjoutEnfant(false)}
          onSaved={(m) => { setAjoutEnfant(false); alert(m); load() }}
        />
      )}
      <div className="bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-4 py-6 sm:px-6">
        <div className="max-w-3xl lg:max-w-6xl mx-auto flex items-start gap-1">
          <BoutonRetour forme="fleche" secours="/famille" className="-ml-3" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1 flex items-center gap-2">{tr("🏠 Noyau Familial")}</h1>
            <p className="text-emerald-50 mt-1 text-sm">
              {tr("Ma famille proche : mes parents, mon foyer, mes enfants — et le Livre que l'on laisse aux siens. Touchez une personne pour ouvrir votre galerie commune.")}
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-3xl lg:max-w-6xl mx-auto px-4 py-6 sm:px-6">
        {/* ════ Ma famille proche : chaque personne est cliquable ════ */}
        <div className="mb-6 space-y-4">
          {(() => {
            const demo = userIsAdmin && !myParents.length && !myChildren.length && !mySpouses.length
            const parents = demo
              ? [{ member: { numeroH: 'DEMO-PERE', prenom: 'Alpha', nomFamille: user?.nomFamille || '', genre: 'HOMME' } as Member, parentType: 'pere', status: undefined }]
              : myParents
            const spouses = demo
              ? [{ member: { numeroH: 'DEMO-CONJOINT', prenom: isMan ? 'Mariama' : 'Ibrahima', nomFamille: user?.nomFamille || '', genre: isMan ? 'FEMME' : 'HOMME' } as Member, status: undefined }]
              : mySpouses
            const kids = demo
              ? [{ member: { numeroH: 'DEMO-ENFANT', prenom: 'Fatoumata', nomFamille: user?.nomFamille || '', genre: 'FEMME' } as Member, status: undefined }]
              : myChildren
            return (
              <>
                {demo && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    {tr("Aperçu admin : exemples de personnes. Touchez-en une pour voir la galerie.")}
                  </p>
                )}
                {/* Ma carte : ma galerie personnelle, que moi seul vois */}
                <div>
                  <GroupHeader title={tr("Moi")} />
                  <button type="button" onClick={() => setGaleriePerso(true)}
                    className="w-full flex items-center gap-3 rounded-xl border border-emerald-200 bg-white dark:bg-gray-800 dark:border-emerald-900/40 p-3 shadow-sm hover:border-emerald-300 hover:bg-emerald-50/50 active:scale-[0.99] transition-all">
                    <MemberAvatar member={{
                      numeroH: user?.numeroH || 'moi', prenom: user?.prenom || 'Moi', nomFamille: user?.nomFamille || '',
                      photo: user?.photo || null, genre: user?.genre
                    }} />
                    <div className="min-w-0 flex-1 text-left">
                      <p className="font-semibold text-gray-900 dark:text-white truncate">{user?.prenom} {user?.nomFamille}</p>
                      <p className="text-xs font-semibold text-emerald-600">{tr("🔒 Ma galerie personnelle")}</p>
                      <p className="text-xs text-gray-400">{tr("Visible uniquement par vous")}</p>
                    </div>
                    <span className="text-2xl text-emerald-500 flex-shrink-0">›</span>
                  </button>
                  {/* Mes notes : toujours visibles, même pendant l'aperçu admin (ce sont mes vraies notes) */}
                  <button type="button" onClick={() => setNotesPerso(true)}
                    className="mt-2 w-full flex items-center gap-3 rounded-xl border border-emerald-200 bg-white dark:bg-gray-800 dark:border-emerald-900/40 p-3 shadow-sm hover:border-emerald-300 hover:bg-emerald-50/50 active:scale-[0.99] transition-all">
                    <span className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center text-2xl flex-shrink-0">📝</span>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-xs font-semibold text-emerald-600">{tr("🔒 Mes notes personnelles")}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">{tr("À faire · Ma semaine · Mon budget")}</p>
                      <p className="text-xs text-gray-400">{tr("Visible uniquement par vous")}</p>
                    </div>
                    <span className="text-2xl text-emerald-500 flex-shrink-0">›</span>
                  </button>
                </div>
                <div>
                  <GroupHeader
                    title={parents.length > 1 ? tr("Mes parents") : tr("Mon parent")}
                    onAdd={parents.length < 2 ? () => setOpenGallery({ kind: 'parent', member: null }) : undefined}
                    addLabel="+ Lier un parent" />
                  {parents.length ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {parents.map(p => (
                        <MemberCard key={p.member.numeroH} member={p.member}
                          badge={p.parentType === 'mere' ? 'Ma mère' : p.parentType === 'pere' ? 'Mon père' : undefined}
                          onOpen={() => setOpenGallery({ kind: 'parent', member: p.member })} />
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-400 italic">{tr("Aucun parent lié pour le moment.")}</p>}
                </div>

                <div>
                  <GroupHeader
                    title={isMan ? plural(spouses.length, 'Mon épouse', 'Mes épouses') : tr("Mon mari")}
                    onAdd={(isMan ? spouses.length < 4 : spouses.length < 1) ? () => setOpenGallery({ kind: 'conjoint', member: null }) : undefined}
                    addLabel={isMan ? '+ Lier une épouse' : '+ Lier mon mari'} />
                  {spouses.length ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {spouses.map(sp => (
                        <MemberCard key={sp.member.numeroH} member={sp.member}
                          badge={sp.status === 'pending' ? tr('En attente de confirmation') : undefined}
                          onOpen={() => setOpenGallery({ kind: 'conjoint', member: sp.member })} />
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-400 italic">{isMan ? tr("Aucune épouse liée pour le moment.") : tr("Aucun mari lié pour le moment.")}</p>}
                </div>

                <div>
                  <GroupHeader
                    title={plural(kids.length, 'Mon enfant', 'Mes enfants')}
                    onAdd={() => setAjoutEnfant(true)}
                    addLabel="+ Ajouter un enfant" />
                  {kids.length ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {kids.map(k => (
                        <MemberCard key={k.member.numeroH} member={k.member}
                          badge={k.status === 'pending' ? tr('En attente de confirmation') : k.member.numeroH.startsWith('ENF-') ? 'Sans compte' : undefined}
                          onOpen={() => setOpenGallery({ kind: 'enfant', member: k.member })} />
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-400 italic">{tr("Aucun enfant lié pour le moment.")}</p>}
                </div>
              </>
            )
          })()}
        </div>

        <h2 className="text-base font-bold text-gray-800 dark:text-gray-200 mb-3">{tr("📖 Noyau & Livre")}</h2>
        {!activeTab && !isDemo ? (
          <div className="text-center py-6">
            <p className="text-4xl mb-3">📖</p>
            <p className="text-gray-600 dark:text-gray-400 max-w-sm mx-auto">
              {tr("Le Livre apparaît dès que vous avez au moins un enfant confirmé dans votre arbre, ou dès que votre père ou votre mère y est enregistré.")}
            </p>
          </div>
        ) : (
          <>
            {isDemo && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
                <strong>{tr("Aperçu (mode démo, visible par les admins)")}</strong>{" "}{tr("— vous n'avez pas encore de noyau réel. Cet aperçu montre à quoi ressemblera cette page une fois que vous aurez un enfant confirmé dans votre arbre.")}
              </div>
            )}

            {tabs.length > 1 && (
              <div className="flex flex-wrap gap-2 mb-5">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`px-4 py-2 rounded-full text-sm font-semibold transition ${
                      activeTab === tab.key
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    {tr(tab.label)}
                  </button>
                ))}
              </div>
            )}

            {current.founder && (
              <>
                <div className="rounded-2xl border border-emerald-100 dark:border-emerald-900/40 bg-white dark:bg-gray-800 p-4 sm:p-5 shadow-sm mb-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <MemberAvatar member={current.founder} size="lg" />
                      <div>
                        <p className="font-bold text-lg text-gray-900 dark:text-white">
                          {current.founder.prenom} {current.founder.nomFamille}
                        </p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          {tr("Fondateur du noyau")}{isMyNoyau ? tr(" (vous)") : ''}
                        </p>
                        {isMyNoyau && (
                          <button type="button" onClick={() => setGaleriePerso(true)}
                            className="mt-1 text-xs font-semibold text-emerald-600 hover:underline">
                            {tr("🔒 Ma galerie personnelle ›")}
                          </button>
                        )}
                        {isMyNoyau && (
                          <button type="button" onClick={() => setNotesPerso(true)}
                            className="mt-1 ml-3 text-xs font-semibold text-emerald-600 hover:underline">
                            {tr("📝 Mes notes personnelles ›")}
                          </button>
                        )}
                        {!isMyNoyau && current.founder && myParents.some(p => p.member.numeroH === current.founder!.numeroH) && (
                          <button type="button" onClick={() => setOpenGallery({ kind: 'parent', member: current.founder! })}
                            className="mt-1 text-xs font-semibold text-emerald-600 hover:underline">
                            {tr("📷 Voir notre galerie ›")}
                          </button>
                        )}
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        current.status === 'actif'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}
                    >
                      {current.status === 'actif' ? tr("🟢 Actif") : tr("📕 Archivé")}
                    </span>
                  </div>
                  {current.status === 'archive' && (
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {tr("Ce noyau est archivé : il devient une page d'histoire, consultable par les générations futures.")}
                    </p>
                  )}
                </div>

                {/* Mon noyau : épouse(s) et enfants sont déjà dans « Ma famille proche » ci-dessus */}
                {!isMyNoyau && !!current.wives?.length && (
                  <div className="mb-4">
                    <h2 className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 uppercase tracking-wide">
                      {plural(current.wives.length, tr("Épouse de {nom}", { nom: current.founder.prenom }), tr("Épouses de {nom}", { nom: current.founder.prenom }))}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {current.wives.map((w) => {
                        const isMyParent = myParents.some(p => p.member.numeroH === w.numeroH)
                        return (
                          <MemberCard key={w.numeroH} member={w}
                            badge={isMyParent ? 'Ma mère' : undefined}
                            onOpen={isMyParent ? () => setOpenGallery({ kind: 'parent', member: w }) : undefined} />
                        )
                      })}
                    </div>
                  </div>
                )}

                {!isMyNoyau && !!current.children?.length && (
                  <div className="mb-4">
                    <h2 className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 uppercase tracking-wide">
                      {plural(current.children.length, tr("Enfant de {nom}", { nom: current.founder.prenom }), tr("Enfants de {nom}", { nom: current.founder.prenom }))}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {current.children.map((c) => (
                        <MemberCard key={c.numeroH} member={c} badge={c.numeroH === user?.numeroH ? 'Vous' : undefined} />
                      ))}
                    </div>
                  </div>
                )}

                <div className="mb-4">
                  <div className="flex flex-wrap items-center justify-between mb-2 gap-3">
                    <h2 className="text-sm font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                      {tr("📖 Le Livre")}
                    </h2>
                    {isMyNoyau && (
                      <button
                        onClick={() => setShowModal(true)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium"
                      >
                        {tr("+ Ajouter")}
                      </button>
                    )}
                  </div>
                  {!current.entries?.length ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                      {isMyNoyau
                        ? tr("Vous n'avez encore rien écrit dans votre livre.")
                        : tr("{nom} n'a encore rien laissé dans son livre.", { nom: current.founder.prenom })}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {current.entries.map((entry) => (
                        <EntryCard
                          key={entry.id}
                          entry={entry}
                          isFounder={!!current.isFounder}
                          founderAlive={current.founder?.type !== 'defunt'}
                          onToggleVisibility={() => toggleEntryVisibility(entry)}
                          onRemove={() => removeEntry(entry)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {showModal && <AddEntryModal onClose={() => setShowModal(false)} onSave={addEntry} />}

      {galeriePerso && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-white flex items-center justify-center text-emerald-600"><button type="button" onClick={() => setGaleriePerso(false)} aria-label={tr("Retour au Noyau")} className="absolute top-3 left-2 w-11 h-11 text-4xl font-bold leading-none text-gray-800">‹</button>{tr("Chargement de la galerie…")}</div>}>
          <GaleriePersonnelle onClose={() => setGaleriePerso(false)} />
        </Suspense>
      )}

      {notesPerso && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-white flex items-center justify-center text-emerald-600"><button type="button" onClick={() => setNotesPerso(false)} aria-label={tr("Retour au Noyau")} className="absolute top-3 left-2 w-11 h-11 text-4xl font-bold leading-none text-gray-800">‹</button>{tr("Chargement de vos notes…")}</div>}>
          <NotesPersonnelles genre={user?.genre} onClose={() => setNotesPerso(false)} />
        </Suspense>
      )}

      {/* ════ Galerie commune avec la personne touchée ════ */}
      {openGallery && (
        <div className="fixed inset-0 z-50 bg-gray-50 dark:bg-gray-900 overflow-y-auto">
          <div className="sticky top-0 z-10 flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-3 py-3 shadow">
            <button type="button" onClick={() => { setOpenGallery(null); load() }}
              className="text-3xl leading-none px-2" aria-label={tr("Retour au Noyau")}>‹</button>
            <div className="min-w-0">
              <p className="font-bold truncate">
                {openGallery.member
                  ? `${openGallery.member.prenom} ${openGallery.member.nomFamille}`
                  : openGallery.kind === 'parent' ? tr("Mes parents") : openGallery.kind === 'enfant' ? tr("Mes enfants") : isMan ? tr("Mon épouse") : tr("Mon mari")}
              </p>
              <p className="text-xs text-emerald-100">{tr("Notre galerie commune")}</p>
            </div>
          </div>
          <Suspense fallback={<p className="p-8 text-center text-emerald-600">{tr("Chargement de la galerie…")}</p>}>
            {openGallery.kind === 'parent' && <ParentsGallery inline focusNumeroH={openGallery.member?.numeroH} />}
            {openGallery.kind === 'enfant' && <EnfantsGallery inline focusNumeroH={openGallery.member?.numeroH} />}
            {openGallery.kind === 'conjoint' && <PartenaireGallery inline focusNumeroH={openGallery.member?.numeroH} />}
          </Suspense>
        </div>
      )}
    </div>
  )
}
