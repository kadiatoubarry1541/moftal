import { IconeMessage } from './IconeMessage'
import CallModal from './CallModal'
import { getSocket } from '../services/socket'
import { trHors, useTraduction, localeDate } from '../i18n/traduction'
import { useState, useEffect, useRef } from 'react'
import { FriendChat } from './FriendChat'
import { CoupleChat } from './CoupleChat'
import { ParentChildChat } from './ParentChildChat'
import { FamilyGroupChat } from './FamilyGroupChat'
import { ResidenceGroupChat, type ResidenceGroupInfo } from './ResidenceGroupChat'
import { ActivityGroupChat, type ActivityGroupInfo } from './ActivityGroupChat'
import { findLocationByCode, getLocationGroupTitle } from '../utils/worldGeography'
import { isActivityBlocked } from '../utils/activityIcons'
import { ActivityIcon } from './ActivityIconBadge'
import LienBadge, { type Lien } from './LienBadge'
import { chargerMessagesNonLus, marquerConversationLue, EVENEMENT_MESSAGES_LUS, type MessagesNonLus } from '../utils/messagesNonLus'
import AvatarPersonne from './AvatarPersonne'
import { EVENEMENT_ECRIRE, legendeMedia, type PersonneAEcrire } from '../utils/ecrire'
import { EVENEMENT_ECRIRE_PRO, prendreConfrereEnAttente, prendreProEnAttente } from '../utils/ecrirePro'
import LogoEtablissement from './LogoEtablissement'
import { texteCompteur } from '../utils/compteur'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

// Chaque liste de contacts porte son lien ; une personne garde le premier
// trouvé (famille, puis voisin, puis même activité) — un seul lien partout.
const CONTACT_ENDPOINTS: { endpoint: string; lien: Lien }[] = [
  { endpoint: 'family-contacts', lien: 'famille' },
  { endpoint: 'quartier-contacts', lien: 'voisin' },
  { endpoint: 'activity-contacts', lien: 'activite' },
]

// Normalise un nom de lieu comme dans Terre ADAM : "TÉLIKO" = "teliko" = "Téliko"
function normalizeLoc(str: string): string {
  return str.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

interface Contact {
  numeroH: string
  prenom?: string
  nomFamille?: string
  photo?: string
  lien?: Lien
  /** Ce que la personne est pour moi : Père, Sœur, Tante… */
  relation?: string | null
}

// Rayons de la messagerie : chaque lien a le sien, jamais mélangé avec un autre
type Rayon = 'tout' | 'pros' | 'famille' | 'voisins' | 'amis' | 'groupes'
const RAYONS: { id: Rayon; emoji: string; titre: string }[] = [
  { id: 'tout', emoji: '💬', titre: 'Tout' },
  { id: 'pros', emoji: '🏢', titre: 'Professionnels' },
  { id: 'famille', emoji: '🏠', titre: 'Famille' },
  { id: 'voisins', emoji: '🏘️', titre: 'Voisins' },
  { id: 'amis', emoji: '👥', titre: 'Amis' },
  { id: 'groupes', emoji: '👨‍👩‍👧‍👦', titre: 'Groupes' },
]
const rayonDuLien = (lien?: Lien | null): Rayon => (lien === 'famille' ? 'famille' : lien === 'voisin' ? 'voisins' : 'amis')
// Au-delà, on cherche la personne par son nom
const MAX_CONTACTS = 60
const sansAccent = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

type ChatType = 'friend' | 'pro' | 'couple' | 'parent' | 'child' | 'family' | 'residence' | 'activity'

// La messagerie "Famille principal" (family_tree_messages) et les groupes de
// quartier/activité n'ont pas de `?linkId=` : le premier est lié à l'arbre côté
// serveur, les seconds ont leur propre id dans l'URL (/groups/:id/messages).
const MESSAGES_PATH: Record<ChatType, string> = {
  friend: '/api/friends/messages',
  pro: '/api/conversations-pro/messages',
  couple: '/api/couple/messages',
  parent: '/api/parent-child/messages',
  child: '/api/parent-child/messages',
  family: '/api/family-tree/messages',
  residence: '/api/residences/groups',
  activity: '/api/activities/groups',
}

const ICONS: Record<ChatType, string> = {
  friend: '👥',
  pro: '🏢',
  couple: '💑',
  parent: '🧓',
  child: '👶',
  family: '👨‍👩‍👧‍👦',
  residence: '🏘️',
  activity: '💼',
}

interface Conversation {
  key: string
  type: ChatType
  linkId: string
  numeroH: string
  label: string
  photo?: string | null
  icon: string
  activityName?: string
  lien?: Lien
  /** Discussion avec un établissement, ou client de mon établissement */
  etablissement?: { nom: string; type: string; logo: string | null; cote: 'client' | 'pro'; confrere?: boolean }
  lastMessage: string
  lastMessageAt: string | null
  lastMessageMine: boolean
}

interface Person {
  numeroH: string
  prenom?: string
  nomFamille?: string
  photo?: string | null
}

interface FriendItem {
  id: string
  numeroH: string
  prenom?: string
  nomFamille?: string
  profilePicture?: string | null
  lien?: Lien | null
}

interface ConversationProItem {
  id: string
  role: 'client' | 'pro'
  /** Discussion entre deux établissements (« Mes confrères ») */
  confrere?: boolean
  nom: string
  photo: string | null
  etablissement: string
  logo: string | null
  typeEtablissement: string
  numeroH: string | null
  dernierMessage: RawMessage | null
}

interface WifeItem {
  link: { id: string }
  wife: Person | null
}

interface RelativeItem {
  id: string
  childNumeroH?: string
  child?: Person | null
  parent?: Person | null
}

interface RawResidenceGroup {
  id: string
  location?: string
  title?: string
  name?: string
  logoUrl?: string | null
  members?: unknown[]
  membersCount?: number
  estResponsable?: boolean
}

interface RawActivityGroup {
  id: string
  name?: string
  activity: string
  pays?: string
}

interface RawMessage {
  messageType?: 'text' | 'image' | 'video' | 'audio'
  type?: 'text' | 'image' | 'video' | 'audio'
  content?: string
  numeroH: string
  created_at?: string
  createdAt?: string
}

// Clé de la conversation côté serveur (/api/unread)
function cleNonLus(type: ChatType, linkId: string): string {
  if (type === 'family') return 'family:'
  if (type === 'parent' || type === 'child') return `pc:${linkId}`
  return `${type}:${linkId}`
}

function previewForMessage(m: RawMessage): string {
  const kind = m.messageType || m.type
  const legende = legendeMedia(m).split('\n')[0]
  if (legende) return `${kind === 'video' ? '🎥' : '📷'} ${legende}`
  if (kind === 'image') return '📷 Photo'
  if (kind === 'video') return '🎥 Vidéo'
  if (kind === 'audio') return '🎤 Message vocal'
  return m.content || ''
}

function formatConvTime(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(localeDate(), { hour: '2-digit', minute: '2-digit' })
  }
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return 'Hier'
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000)
  if (diffDays < 7) return d.toLocaleDateString(localeDate(), { weekday: 'short' })
  return d.toLocaleDateString(localeDate(), { day: '2-digit', month: '2-digit' })
}

interface SessionUser {
  numeroH: string
  prenom?: string
  nomFamille?: string
  quartierCode?: string
  lieu1?: string
  lieuResidence1?: string
  quartierCode2?: string
  lieu2?: string
  lieuResidence2?: string
  quartierCode3?: string
  lieu3?: string
  lieuResidence3?: string
  sousPrefectureCode?: string
  sousPrefecture?: string
  pays?: string
  activite1?: string
  activite2?: string
  activite3?: string
  role?: string
  isAdmin?: boolean
}

// Réplique minimale de utils/auth.ts isAdmin() — évitée ici pour ne pas
// forcer prenom/nomFamille en champs requis sur SessionUser.
function isAdminUser(u: SessionUser | null): boolean {
  if (!u) return false
  const role = u.role?.toLowerCase() || ''
  return (
    role === 'admin' || role === 'super-admin' || role === 'administrator' ||
    u.isAdmin === true || u.numeroH === 'G7C7P7R7E7F7 7'
  )
}

export function FloatingMessenger() {
  const { tr } = useTraduction()
  const [open, setOpen] = useState(false)
  const [userData, setUserData] = useState<SessionUser | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [residenceGroups, setResidenceGroups] = useState<Record<string, ResidenceGroupInfo>>({})
  const [activityGroups, setActivityGroups] = useState<Record<string, ActivityGroupInfo>>({})
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(false)
  const [rayon, setRayon] = useState<Rayon>('tout')
  const [recherche, setRecherche] = useState('')
  const [starting, setStarting] = useState<string | null>(null)
  const [chat, setChat] = useState<{ type: ChatType; linkId: string; label: string; numeroH?: string; logo?: string | null; typeEtablissement?: string; sousTitre?: string } | null>(null)
  const [appel, setAppel] = useState<{ to: string; toName: string; callType: 'audio' | 'video'; conversationPro?: string } | null>(null)
  const [nonLus, setNonLus] = useState<MessagesNonLus>({ total: 0, conversations: {} })

  // Bouton « retour » du téléphone : la messagerie occupe une entrée de
  // l'historique. Retour depuis une discussion → la liste ; retour depuis la
  // liste (ou ✕) → la page où l'on était. Jamais l'application fermée.
  const entreeHistorique = useRef(false)
  const depuisListe = useRef(false)
  const toutFermer = useRef(false)
  const chatOuvert = useRef(false)
  chatOuvert.current = !!chat

  useEffect(() => {
    if ((open || chat) && !entreeHistorique.current) {
      window.history.pushState({ ...(window.history.state || {}), moftalMessenger: true }, '')
      entreeHistorique.current = true
    }
  }, [open, chat])

  useEffect(() => {
    const surRetour = () => {
      if (!entreeHistorique.current) return
      entreeHistorique.current = false
      if (!toutFermer.current && chatOuvert.current && depuisListe.current) {
        depuisListe.current = false
        setChat(null)
        setOpen(true)
        return
      }
      toutFermer.current = false
      depuisListe.current = false
      setChat(null)
      setOpen(false)
    }
    window.addEventListener('popstate', surRetour)
    return () => window.removeEventListener('popstate', surRetour)
  }, [])

  const fermerMessagerie = () => {
    if (entreeHistorique.current) {
      toutFermer.current = true
      window.history.back()
    } else {
      setChat(null)
      setOpen(false)
    }
  }

  // Compteur de messages non lus : au chargement, toutes les 30 s, au retour
  // sur l'application et dès qu'une conversation est lue.
  useEffect(() => {
    let actif = true
    const rafraichir = () => {
      if (document.visibilityState === 'hidden') return
      chargerMessagesNonLus().then(n => {
        if (!actif || !n) return
        setNonLus(n)
        // Même chiffre sur l'icône de l'application installée 
        const nav = navigator as Navigator & { setAppBadge?: (c?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
        ;(n.total > 0 ? nav.setAppBadge?.(n.total) : nav.clearAppBadge?.())?.catch(() => {})
      })
    }
    // Nouveau message reçu pendant que l'application est ouverte (notification)
    const surMessageSW = (e: MessageEvent) => { if (e.data?.type === 'nouveau-message') rafraichir() }
    navigator.serviceWorker?.addEventListener('message', surMessageSW)
    rafraichir()
    const minuterie = window.setInterval(rafraichir, 30000)
    window.addEventListener(EVENEMENT_MESSAGES_LUS, rafraichir)
    window.addEventListener('focus', rafraichir)
    document.addEventListener('visibilitychange', rafraichir)
    return () => {
      actif = false
      window.clearInterval(minuterie)
      window.removeEventListener(EVENEMENT_MESSAGES_LUS, rafraichir)
      window.removeEventListener('focus', rafraichir)
      document.removeEventListener('visibilitychange', rafraichir)
      navigator.serviceWorker?.removeEventListener('message', surMessageSW)
    }
  }, [])

  useEffect(() => {
    const session = localStorage.getItem('session_user')
    if (!session) return
    let cached: SessionUser | null = null
    try {
      const parsed = JSON.parse(session)
      cached = parsed.userData || parsed
      setUserData(cached)
    } catch {
      return
    }

    // La session locale peut être incomplète (quartier/activité non
    // synchronisés) : on rafraîchit depuis le serveur, comme Terre ADAM
    // et Activité le font déjà, pour que le bouton flottant voie les
    // mêmes groupes que ces pages.
    const token = localStorage.getItem('token')
    if (!token || !cached) return
    fetch(`${API_BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d?.success || !d.user) return
        setUserData(prev => ({ ...(prev || {}), ...d.user }))
      })
      .catch(() => {
        // hors-ligne : on garde la session en cache
      })
  }, [])

  const fetchLastMessage = async (type: ChatType, linkId: string) => {
    try {
      const token = localStorage.getItem('token')
      const url = type === 'family'
        ? `${API_BASE}${MESSAGES_PATH[type]}`
        : type === 'residence' || type === 'activity'
        ? `${API_BASE}${MESSAGES_PATH[type]}/${encodeURIComponent(linkId)}/messages`
        : `${API_BASE}${MESSAGES_PATH[type]}?linkId=${encodeURIComponent(linkId)}`
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!data?.success || !data.messages?.length) return null
      const last: RawMessage = data.messages[data.messages.length - 1]
      return {
        content: previewForMessage(last),
        at: last.created_at || last.createdAt || null,
        numeroH: last.numeroH,
      }
    } catch {
      return null
    }
  }

  const loadConversations = async (me?: SessionUser | null) => {
    const myNumeroH = me?.numeroH
    try {
      const token = localStorage.getItem('token')
      const headers = { Authorization: `Bearer ${token}` }

      // Mes quartiers (résidence 1, 2, 3) — jusqu'à 3 groupes possibles
      const quartierCodes = [
        me?.quartierCode || me?.lieu1 || me?.lieuResidence1 || null,
        me?.quartierCode2 || me?.lieu2 || me?.lieuResidence2 || null,
        me?.quartierCode3 || me?.lieu3 || me?.lieuResidence3 || null,
      ].filter((c): c is string => !!c && normalizeLoc(c) !== 'non specifie')
      const admin = isAdminUser(me)

      // Mes activités professionnelles (Activité 1, 2, 3) — un groupe par
      // activité réelle, avec le logo Lucide propre à cette activité. Un
      // admin sans activité renseignée voit quand même ses 3 groupes
      // (mêmes noms par défaut que la page Activité : "Activité 1/2/3").
      const activityNames = admin
        ? [me?.activite1 || 'Activité 1', me?.activite2 || 'Activité 2', me?.activite3 || 'Activité 3']
          .filter(a => !isActivityBlocked(a))
        : [me?.activite1 || null, me?.activite2 || null, me?.activite3 || null]
          .filter((a): a is string => !!a && !isActivityBlocked(a))
      const userPays = me?.pays || me?.lieuResidence1 || ''

      // Un admin sans quartier renseigné voit quand même un groupe de
      // quartier (même repli que Terre ADAM : liste sans filtre de lieu).
      const residenceLocs = quartierCodes.length > 0 ? quartierCodes.map(normalizeLoc) : (admin ? [''] : [])

      const [prosRes, friendsRes, wivesRes, partnerRes, childrenRes, parentsRes, ...residenceResList] = await Promise.all([
        fetch(`${API_BASE}/api/conversations-pro/list`, { headers }).then(r => r.json()).catch((): null => null),
        fetch(`${API_BASE}/api/friends/list`, { headers }).then(r => r.json()).catch((): null => null),
        fetch(`${API_BASE}/api/couple/my-wives`, { headers }).then(r => r.json()).catch((): null => null),
        fetch(`${API_BASE}/api/couple/my-partner`, { headers }).then(r => r.json()).catch((): null => null),
        fetch(`${API_BASE}/api/parent-child/my-children`, { headers }).then(r => r.json()).catch((): null => null),
        fetch(`${API_BASE}/api/parent-child/my-parents`, { headers }).then(r => r.json()).catch((): null => null),
        ...residenceLocs.map(loc =>
          fetch(`${API_BASE}/api/residences/groups?location=${encodeURIComponent(loc)}`, { headers }).then(r => r.json()).catch((): null => null)
        ),
      ])

      // Groupes d'activité — récupérés séparément (et créés au besoin) car
      // ils dépendent du nom réel de l'activité + du pays de l'utilisateur.
      const activityResList = await Promise.all(activityNames.map(async (name) => {
        const paysParam = userPays ? `&pays=${encodeURIComponent(userPays)}` : ''
        const data = await fetch(`${API_BASE}/api/activities/groups?activity=${encodeURIComponent(name)}${paysParam}`, { headers })
          .then(r => r.json()).catch((): null => null)
        let group: RawActivityGroup | null = data?.success ? ((data.groups || []).find((g: RawActivityGroup) => (g.pays || '') === userPays) || data.groups?.[0] || null) : null
        if (!group) {
          group = await fetch(`${API_BASE}/api/activities/groups`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: `${name}${userPays ? ` — ${userPays}` : ''}`, activity: name, pays: userPays, createdBy: myNumeroH }),
          }).then(r => r.json()).then(d => d?.group || null).catch((): null => null)
        }
        return group ? { name, group } : null
      }))

      const base: Omit<Conversation, 'lastMessage' | 'lastMessageAt' | 'lastMessageMine'>[] = []

      // Famille principal — le groupe familial entier (family_tree_messages),
      // triée comme les autres selon l'activité la plus récente.
      base.push({ key: 'family', type: 'family', linkId: '', numeroH: '', label: 'Famille principal', photo: null, icon: ICONS.family })

      if (friendsRes?.success) {
        (friendsRes.friends || []).forEach((f: FriendItem) => {
          base.push({ key: `friend-${f.id}`, type: 'friend', linkId: f.id, numeroH: f.numeroH, label: `${f.prenom || ''} ${f.nomFamille || ''}`.trim(), photo: f.profilePicture, icon: ICONS.friend, lien: f.lien || 'connaissance' })
        })
      }

      // Épouse(s) — si aucune trouvée via my-wives (cas femme, ou pas encore
      // synchronisé côté homme), on retombe sur my-partner.
      const wives: WifeItem[] = wivesRes?.success ? (wivesRes.wives || []) : []
      if (wives.length > 0) {
        wives.forEach((w) => {
          if (!w.wife) return
          base.push({ key: `couple-${w.link.id}`, type: 'couple', linkId: w.link.id, numeroH: w.wife.numeroH, label: `${w.wife.prenom || ''} ${w.wife.nomFamille || ''}`.trim(), photo: w.wife.photo, icon: ICONS.couple, lien: 'famille' })
        })
      } else if (partnerRes?.success && partnerRes.partner && partnerRes.link) {
        base.push({ key: `couple-${partnerRes.link.id}`, type: 'couple', linkId: partnerRes.link.id, numeroH: partnerRes.partner.numeroH, label: `${partnerRes.partner.prenom || ''} ${partnerRes.partner.nomFamille || ''}`.trim(), photo: partnerRes.partner.photo, icon: ICONS.couple, lien: 'famille' })
      }

      if (childrenRes?.success) {
        (childrenRes.children || []).forEach((c: RelativeItem) => {
          // Enfant sans compte (fiche ajoutée par un parent) : pas de messagerie
          if (!c.child || c.child.numeroH.startsWith('ENF-')) return
          base.push({ key: `child-${c.id}`, type: 'child', linkId: c.id, numeroH: c.child.numeroH, label: `${c.child.prenom || ''} ${c.child.nomFamille || ''}`.trim(), photo: c.child.photo, icon: ICONS.child, lien: 'famille' })
        })
      }

      if (parentsRes?.success) {
        (parentsRes.parents || []).forEach((p: RelativeItem) => {
          // Pour un administrateur, le serveur renvoie tous les liens : seuls les miens
          if (!p.parent || (p.childNumeroH && p.childNumeroH !== myNumeroH)) return
          base.push({ key: `parent-${p.id}`, type: 'parent', linkId: p.id, numeroH: p.parent.numeroH, label: `${p.parent.prenom || ''} ${p.parent.nomFamille || ''}`.trim(), photo: p.parent.photo, icon: ICONS.parent, lien: 'famille' })
        })
      }

      // Groupes de quartier (Résidence 1/2/3) — un groupe par quartier réel,
      // avec son propre logo, comme dans Terre ADAM.
      const seenGroupIds = new Set<string>()
      const groupsByKey: Record<string, ResidenceGroupInfo> = {}
      residenceResList.forEach((data: { success?: boolean; groups?: RawResidenceGroup[] } | null) => {
        const g = data?.success ? (data.groups || [])[0] : null
        if (!g || seenGroupIds.has(g.id)) return
        seenGroupIds.add(g.id)
        const displayName = findLocationByCode(g.location) ? getLocationGroupTitle(g.location) : (g.title || g.name)
        const logoSrc = g.logoUrl ? (String(g.logoUrl).startsWith('http') ? g.logoUrl : `${API_BASE}${g.logoUrl}`) : null
        const info: ResidenceGroupInfo = { id: g.id, name: displayName, title: displayName, logoUrl: g.logoUrl, location: g.location, members: g.members || [], membersCount: g.membersCount, estResponsable: g.estResponsable }
        groupsByKey[g.id] = info
        base.push({ key: `residence-${g.id}`, type: 'residence', linkId: g.id, numeroH: '', label: displayName, photo: logoSrc, icon: ICONS.residence })
      })
      setResidenceGroups(groupsByKey)

      // Groupes d'activité — chacun garde le logo Lucide propre à son activité.
      const activityGroupsByKey: Record<string, ActivityGroupInfo> = {}
      const seenActivityIds = new Set<string>()
      activityResList.forEach(entry => {
        if (!entry || seenActivityIds.has(entry.group.id)) return
        seenActivityIds.add(entry.group.id)
        const info: ActivityGroupInfo = { id: entry.group.id, name: entry.group.name || entry.name, activity: entry.name }
        activityGroupsByKey[entry.group.id] = info
        base.push({ key: `activity-${entry.group.id}`, type: 'activity', linkId: entry.group.id, numeroH: '', label: entry.name, photo: null, icon: ICONS.activity, activityName: entry.name })
      })
      setActivityGroups(activityGroupsByKey)

      // Dernier message de chaque conversation — pour trier et afficher un
      // aperçu.
      const withLast: Conversation[] = await Promise.all(
        base.map(async conv => {
          const last = await fetchLastMessage(conv.type, conv.linkId)
          return {
            ...conv,
            lastMessage: last?.content || '',
            lastMessageAt: last?.at || null,
            lastMessageMine: !!(last && myNumeroH && last.numeroH === myNumeroH),
          }
        })
      )

      // Établissements à qui j'écris, et clients de mon établissement (le serveur
      // donne déjà le dernier message)
      if (prosRes?.success) {
        (prosRes.conversations || []).forEach((c: ConversationProItem) => {
          const d = c.dernierMessage
          withLast.push({
            key: `pro-${c.id}`, type: 'pro', linkId: c.id, numeroH: c.numeroH || '', label: c.nom, photo: c.photo, icon: ICONS.pro,
            etablissement: { nom: c.etablissement, type: c.typeEtablissement, logo: c.logo, cote: c.role, confrere: c.confrere },
            lastMessage: d ? previewForMessage(d) : '', lastMessageAt: d?.created_at || null, lastMessageMine: !!d && d.numeroH === myNumeroH,
          })
        })
      }

      withLast.sort((a, b) => {
        if (!a.lastMessageAt && !b.lastMessageAt) return a.label.localeCompare(b.label)
        if (!a.lastMessageAt) return 1
        if (!b.lastMessageAt) return -1
        return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      })

      setConversations(withLast)
    } catch {
      // non bloquant
    }
  }

  const loadContacts = async () => {
    setContacts([])
    try {
      const token = localStorage.getItem('token')
      const results = await Promise.all(
        CONTACT_ENDPOINTS.map(({ endpoint }) =>
          fetch(`${API_BASE}/api/friends/${endpoint}`, {
            headers: { Authorization: `Bearer ${token}` },
          }).then(res => res.json()).catch((): null => null)
        )
      )
      const byNumeroH = new Map<string, Contact>()
      results.forEach((data, i) => {
        if (data?.success) {
          (data.contacts || []).forEach((c: Contact) => {
            if (!byNumeroH.has(c.numeroH)) byNumeroH.set(c.numeroH, { ...c, lien: CONTACT_ENDPOINTS[i].lien })
          })
        }
      })
      setContacts([...byNumeroH.values()])
    } catch {
      // non bloquant
    }
  }

  const openPicker = async () => {
    setOpen(true)
    setLoading(true)
    await Promise.all([loadConversations(userData), loadContacts()])
    setLoading(false)
  }

  // Ouverture depuis la cloche des notifications (« 💬 N nouveaux messages »)
  useEffect(() => {
    const ouvrir = () => { openPicker() }
    window.addEventListener('ouvrir-messagerie', ouvrir)
    return () => window.removeEventListener('ouvrir-messagerie', ouvrir)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.numeroH])

  // Ouverture depuis une notification de message (/compte?messages=1)
  useEffect(() => {
    if (!userData) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('messages') !== '1') return
    params.delete('messages')
    const reste = params.toString()
    window.history.replaceState(window.history.state, '', window.location.pathname + (reste ? `?${reste}` : '') + window.location.hash)
    openPicker()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.numeroH])

  const openConversation = (conv: Conversation) => {
    marquerConversationLue(cleNonLus(conv.type, conv.linkId))
    depuisListe.current = true
    setOpen(false)
    const e = conv.etablissement
    setChat({
      type: conv.type, linkId: conv.linkId, label: conv.label, numeroH: conv.numeroH,
      ...(e ? { logo: e.logo, typeEtablissement: e.type, sousTitre: e.cote === 'pro' ? trHors('Votre établissement : {nom}', { nom: e.nom }) : undefined } : {}),
    })
  }

  // Écrire à une personne vue ailleurs sur Moftal (quartier, arbre, groupe…)
  useEffect(() => {
    if (!userData?.numeroH) return
    const ecrire = (e: Event) => {
      const { numeroH, nom } = (e as CustomEvent<PersonneAEcrire>).detail || {}
      if (numeroH && numeroH !== userData.numeroH) startConversation({ numeroH, prenom: nom })
    }
    window.addEventListener(EVENEMENT_ECRIRE, ecrire)
    return () => window.removeEventListener(EVENEMENT_ECRIRE, ecrire)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.numeroH])

  // Écrire à un établissement (liste des services, page de rendez-vous)
  useEffect(() => {
    if (!userData?.numeroH) return
    const ouvrirConfrere = async (lienId: string) => {
      try {
        const res = await fetch(`${API_BASE}/api/conversations-pro/list`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
        const d = await res.json()
        const c = ((d.conversations || []) as ConversationProItem[]).find((x) => x.id === lienId)
        if (!c) { alert(trHors(d.message || "Impossible d'ouvrir cette conversation")); return }
        marquerConversationLue(cleNonLus('pro', c.id))
        setOpen(false)
        setChat({
          type: 'pro', linkId: c.id, label: c.nom, numeroH: c.numeroH || undefined, logo: c.logo, typeEtablissement: c.typeEtablissement,
          sousTitre: trHors('Votre établissement : {nom}', { nom: c.etablissement }),
        })
      } catch {
        alert(trHors("Erreur de connexion au serveur"))
      }
    }
    const ouvrirPro = async () => {
      const lienId = prendreConfrereEnAttente()
      if (lienId) return ouvrirConfrere(lienId)
      const professionalAccountId = prendreProEnAttente()
      if (!professionalAccountId) return
      try {
        const res = await fetch(`${API_BASE}/api/conversations-pro/ouvrir`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ professionalAccountId }),
        })
        const d = await res.json()
        if (!d.success) { alert(trHors(d.message || "Impossible d'ouvrir cette conversation")); return }
        setOpen(false)
        setChat({ type: 'pro', linkId: d.linkId, label: d.nom, numeroH: d.numeroH || undefined, logo: d.photo, typeEtablissement: d.type })
      } catch {
        alert(trHors("Erreur de connexion au serveur"))
      }
    }
    ouvrirPro()
    window.addEventListener(EVENEMENT_ECRIRE_PRO, ouvrirPro)
    return () => window.removeEventListener(EVENEMENT_ECRIRE_PRO, ouvrirPro)
  }, [userData?.numeroH])

  const startConversation = async (contact: Contact) => {
    setStarting(contact.numeroH)
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/friends/start-conversation`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toUser: contact.numeroH }),
      })
      const data = await res.json()
      if (data.success) {
        // Ouverte depuis la liste : « retour » y revient ; depuis une page, on y reste
        if (open) depuisListe.current = true
        setOpen(false)
        setChat({ type: data.type || 'friend', linkId: data.linkId, label: `${contact.prenom || ''} ${contact.nomFamille || ''}`.trim(), numeroH: contact.numeroH })
      } else {
        alert(trHors(data.message || "Impossible d'ouvrir cette conversation"))
      }
    } catch {
      alert(tr("Erreur de connexion au serveur"))
    } finally {
      setStarting(null)
    }
  }

  // Contacts "nouvelle conversation" qui n'ont pas déjà une conversation existante affichée au-dessus
  const conversationNumeroHs = new Set(conversations.filter(c => c.type !== 'pro').map(c => c.numeroH))
  const relations = new Map(contacts.map(c => [c.numeroH, c.relation]))
  const cherche = sansAccent(recherche.trim())
  const garde = (r: Rayon, nom: string, relation?: string | null) =>
    (rayon === 'tout' || rayon === r) && (!cherche || sansAccent(`${nom} ${relation ? `${relation} ${tr(relation)}` : ''}`).includes(cherche))
  const conversationsVues = conversations.filter(c =>
    garde(c.type === 'pro' ? 'pros' : c.type === 'family' || c.type === 'residence' || c.type === 'activity' ? 'groupes' : rayonDuLien(c.lien), c.etablissement ? `${c.label} ${c.etablissement.nom}` : c.label, c.type === 'pro' ? null : relations.get(c.numeroH)))
  const newContacts = contacts.filter(c => !conversationNumeroHs.has(c.numeroH) && garde(rayonDuLien(c.lien), `${c.prenom || ''} ${c.nomFamille || ''}`, c.relation))

  return (
    <>
      {/* Bouton flottant : il monte et redescend doucement ; le Guide IA, lui,
          reste fixe. Il ne descend jamais plus bas que --bas-messagerie (calculé par
          l'accueil) : les deux ne se touchent jamais. Il s'arrête sous le doigt, et pour
          les téléphones réglés sur « moins d'animations ». */}
      <style>{`
        @keyframes flotterMessagerie {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(var(--flottement-messagerie, -3rem)); }
        }
        .bouton-messagerie { animation: flotterMessagerie 5s ease-in-out infinite; }
        .bouton-messagerie:hover, .bouton-messagerie:active, .bouton-messagerie:focus-visible { animation-play-state: paused; }
        .bouton-messagerie { width: 56px; height: 56px; min-width: 56px; min-height: 56px; }
        /* Petit téléphone ou téléphone couché : bouton plus petit, qui flotte
           doucement, pour ne pas passer devant le contenu */
        @media (max-width: 359px), (max-height: 500px) {
          .bouton-messagerie { --taille-messagerie: 46px; width: 46px; height: 46px; min-width: 46px; min-height: 46px; }
          html:not(.messagerie-au-dessus) .bouton-messagerie { --flottement-messagerie: -12px; }
          .bouton-messagerie svg { width: 26px; height: 26px; }
        }
        /* Accueil : sur la même ligne verticale que le Guide IA, même taille ; il parcourt
           toute la place entre l'annonce et l'arbre (--flottement-messagerie : UserDashboard) */
        .messagerie-au-dessus .bouton-messagerie { --taille-messagerie: 48px; width: 48px; height: 48px; min-width: 48px; min-height: 48px; animation-duration: 4s; }
        .messagerie-au-dessus .bouton-messagerie svg { width: 27px; height: 27px; }
        @media (prefers-reduced-motion: reduce) { .bouton-messagerie { animation: none !important; } }
      `}</style>
      <button
        aria-label={tr("Ouvrir la messagerie")}
        onClick={openPicker}
        className="bouton-messagerie fixed z-[48] rounded-full bg-gradient-to-r from-emerald-500 to-sky-500 text-white shadow-lg hover:shadow-xl active:scale-95 transition-shadow flex items-center justify-center text-2xl"
        style={{ right: 'calc(var(--centre-messagerie, calc(max(1rem, env(safe-area-inset-right, 0px)) + var(--taille-messagerie, 56px) / 2)) - var(--taille-messagerie, 56px) / 2)', bottom: 'var(--bas-messagerie, clamp(4.5rem, 14dvh, 7rem))' }}
      >
        <IconeMessage taille={32} />
        {nonLus.total > 0 && (
          <span
            aria-label={tr("{n} message(s) non lu(s)", { n: nonLus.total })}
            className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center ring-2 ring-white"
          >
            {texteCompteur(nonLus.total)}
          </span>
        )}
      </button>

      {/* Sélection du destinataire / conversations */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/40" onClick={fermerMessagerie} aria-hidden />
          <div className="relative bg-white rounded-none sm:rounded-xl shadow-xl w-full h-full sm:h-auto sm:max-h-[85vh] sm:w-[min(96vw,460px)] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b flex-shrink-0">
              <h3 className="text-base font-semibold flex items-center gap-1.5"><IconeMessage taille={20} bulle="#0d9488" points="#ffffff" />{" "}{tr("Messages")}</h3>
              <button className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-gray-100" onClick={fermerMessagerie} aria-label={tr("Fermer")}>✕</button>
            </div>

            <div className="flex-shrink-0 border-b px-3 py-2 space-y-2">
              <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)}
                placeholder={tr("Chercher un nom, une tante, un voisin…")} aria-label={tr("Chercher une personne")}
                className="w-full min-w-0 px-3 py-2 rounded-full border border-gray-200 bg-gray-50 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300" />
              <div className="flex gap-1.5 overflow-x-auto" role="tablist">
                {RAYONS.map(r => (
                  <button key={r.id} role="tab" aria-selected={rayon === r.id} onClick={() => setRayon(r.id)}
                    className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${rayon === r.id ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
                    <span aria-hidden>{r.emoji}</span> {tr(r.titre)}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-y-auto flex-1 min-h-0">
              {loading ? (
                <div className="text-center py-8 text-sm text-gray-500">{tr("Chargement...")}</div>
              ) : (
                <>
                  {conversationsVues.map(conv => {
                    const nbNonLus = nonLus.conversations[cleNonLus(conv.type, conv.linkId)] || 0
                    return (
                    <button
                      key={conv.key}
                      onClick={() => openConversation(conv)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 border-b border-gray-100"
                    >
                      <div className="relative w-11 h-11 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold shrink-0">
                        {conv.type === 'activity' && conv.activityName
                          ? <ActivityIcon name={conv.activityName} size={22} />
                          : conv.etablissement?.cote === 'client' || conv.etablissement?.confrere
                          ? <span className="w-11 h-11 rounded-full overflow-hidden ring-1 ring-gray-200"><LogoEtablissement src={conv.photo} name={conv.label} type={conv.etablissement.type} /></span>
                          : <AvatarPersonne nom={conv.label} photo={conv.photo} taille={44} />}
                        <span className="absolute -bottom-0.5 -right-0.5 text-[11px] leading-none">{conv.icon}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 text-sm truncate">{conv.type === 'pro' ? conv.label : tr(conv.label)}</p>
                        {conv.etablissement?.cote === 'pro' && <p className="text-[11px] font-semibold text-teal-700 truncate">{tr("Votre établissement : {nom}", { nom: conv.etablissement.nom })}</p>}
                        {conv.lien && <LienBadge lien={conv.lien} relation={conv.lien === 'famille' ? relations.get(conv.numeroH) : null} className="mt-0.5" />}
                        <p className={`text-xs truncate ${nbNonLus > 0 ? 'text-gray-900 font-semibold' : 'text-gray-500'}`}>
                          {conv.lastMessage ? (conv.lastMessageMine ? trHors("Vous : {a}", { a: conv.lastMessage }) : conv.lastMessage) : tr("Dites bonjour 👋")}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0 self-start pt-0.5">
                        {conv.lastMessageAt && (
                          <span className={`text-[11px] ${nbNonLus > 0 ? 'text-emerald-600 font-semibold' : 'text-gray-400'}`}>{formatConvTime(conv.lastMessageAt)}</span>
                        )}
                        {nbNonLus > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center">
                            {texteCompteur(nbNonLus)}
                          </span>
                        )}
                      </div>
                    </button>
                    )
                  })}

                  {newContacts.length > 0 && (
                    <div className="p-3 space-y-2">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-0.5">{tr("Nouvelle conversation")}</p>
                      {newContacts.slice(0, MAX_CONTACTS).map(c => (
                        <div key={c.numeroH} className="flex items-center gap-3 border border-gray-200 rounded-xl p-2.5">
                          <AvatarPersonne nom={c.prenom || ''} photo={c.photo} />
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-gray-900 text-sm break-words">{c.prenom} {c.nomFamille}</p>
                            {c.lien && <LienBadge lien={c.lien} relation={c.relation} className="mt-0.5" />}
                          </div>
                          <button
                            onClick={() => startConversation(c)}
                            disabled={starting === c.numeroH}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shrink-0"
                          >
                            {starting === c.numeroH ? '...' : tr("Écrire")}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {newContacts.length > MAX_CONTACTS && (
                    <p className="text-center pb-4 text-xs text-gray-500">{tr("Cherchez un nom pour voir les autres.")}</p>
                  )}
                  {conversationsVues.length === 0 && newContacts.length === 0 && (
                    <div className="text-center py-8 px-4 text-sm text-gray-500">{tr("Personne à écrire pour le moment.")}</div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fenêtre de discussion */}
      {chat && userData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" onClick={fermerMessagerie}>
          <div className="bg-white rounded-none sm:rounded-lg w-full h-full sm:h-auto sm:max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-violet-600 px-4 py-3 flex items-center justify-between">
              <h3 className="text-white font-bold text-base flex items-center gap-1.5 min-w-0">
                {chat.type === 'pro'
                  ? <span className="w-9 h-9 rounded-full overflow-hidden bg-white flex-shrink-0"><LogoEtablissement src={chat.logo} name={chat.label} type={chat.typeEtablissement} /></span>
                  : <IconeMessage taille={20} />}{' '}
                <span className="min-w-0">
                  <span className="block truncate">{chat.type === 'pro' ? chat.label : tr(chat.label)}</span>
                  {chat.sousTitre && <span className="block truncate text-[11px] font-medium text-white/80">{chat.sousTitre}</span>}
                </span>
              </h3>
              <div className="flex items-center gap-2 flex-shrink-0">
                {/* Discussion à deux : appel audio ou vidéo, dans Moftal */}
                {chat.numeroH && (['audio', 'video'] as const).map(callType => (
                  <button key={callType} onClick={() => setAppel({ to: chat.numeroH!, toName: chat.label, callType, conversationPro: chat.type === 'pro' ? chat.linkId : undefined })}
                    aria-label={trHors(callType === 'audio' ? 'Appeler' : 'Appel vidéo')}
                    className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-lg">
                    {callType === 'audio' ? '📞' : '📹'}
                  </button>
                ))}
                <button onClick={fermerMessagerie} aria-label={tr("Fermer la discussion")} className="w-10 h-10 text-white/80 hover:text-white text-xl leading-none">✕</button>
              </div>
            </div>
            <div className="p-3">
              {chat.type === 'friend' && <FriendChat key={chat.linkId} linkId={chat.linkId} myNumeroH={userData.numeroH} partnerLabel={chat.label} />}
              {chat.type === 'pro' && <FriendChat key={chat.linkId} messagerie="pro" linkId={chat.linkId} myNumeroH={userData.numeroH} partnerLabel={chat.label} />}
              {chat.type === 'couple' && <CoupleChat key={chat.linkId} linkId={chat.linkId} myNumeroH={userData.numeroH} partnerLabel={chat.label} />}
              {(chat.type === 'parent' || chat.type === 'child') && <ParentChildChat key={chat.linkId} linkId={chat.linkId} myNumeroH={userData.numeroH} partnerLabel={chat.label} />}
              {chat.type === 'family' && <FamilyGroupChat myNumeroH={userData.numeroH} prenom={userData.prenom} nomFamille={userData.nomFamille} />}
              {chat.type === 'residence' && residenceGroups[chat.linkId] && (
                <ResidenceGroupChat group={residenceGroups[chat.linkId]} myNumeroH={userData.numeroH} userData={userData} />
              )}
              {chat.type === 'activity' && activityGroups[chat.linkId] && (
                <ActivityGroupChat group={activityGroups[chat.linkId]} myNumeroH={userData.numeroH} userData={userData} />
              )}
            </div>
          </div>
        </div>
      )}

      {appel && userData && (
        <CallModal
          socket={getSocket()}
          currentUser={{ numeroH: userData.numeroH, prenom: userData.prenom || '', nomFamille: userData.nomFamille || '' }}
          outgoingCall={appel}
          onClose={() => setAppel(null)}
        />
      )}
    </>
  )
}
