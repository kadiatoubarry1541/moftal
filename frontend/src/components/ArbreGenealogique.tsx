import { trHors } from "../i18n/traduction";
import { ecrireA } from '../utils/ecrire'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useTraduction } from "../i18n/traduction";
import { useNavigate } from 'react-router-dom'
import { getNumeroHForDisplay } from '../utils/auth'
import './ArbreGenealogique.css'
import { buildFamilyTree, getTreeCompletionRecommendations, CercleDesRacinesCounts } from '../services/FamilyTreeBuilder'
import { InvitationManager } from '../utils/invitationManager'
import type { Invitation } from '../types/invitation.ts'
import { useI18n } from '../i18n/useI18n'
import { InvitationsReceived } from './InvitationsReceived'
import AjouterEnfantModal from './AjouterEnfantModal'
import ChampPersonne from './ChampPersonne'
import type { UserData } from '../utils/auth'
import type { ArbreConjoint, DefuntServeur, LienParent, PersonneLiee } from '../types/arbre'
import Pastille from './Pastille'
import { useNouveautes } from '../utils/nouveautes'
import { useContenuStable } from '../utils/useContenuStable'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');

/** Adresse de photo sûre pour une image : web (https), image intégrée ou chemin du
 *  site — jamais un lien « javascript: » ou autre venu d'une donnée saisie. */
function photoSure(url?: string | null): string | undefined {
  const u = String(url || '').trim()
  if (!u) return undefined
  // Image intégrée (photo envoyée depuis le téléphone)
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(u)) return u
  try {
    const adresse = new URL(u, window.location.origin)
    // Adresse reconstruite : seuls http(s) et blob passent, jamais « javascript: »
    return ['http:', 'https:', 'blob:'].includes(adresse.protocol) ? adresse.href : undefined
  } catch {
    return undefined
  }
}

type RelationAjout = 'pere' | 'mere' | 'enfant' | 'conjoint' | 'frere' | 'soeur'
  | 'grand-pere' | 'grand-mere' | 'oncle' | 'tante' | 'cousin' | 'cousine' | 'neveu' | 'niece'
/** Relations pour lesquelles on précise le côté (famille du père ou de la mère) */
// Nom affiché d'un lien de parenté (la valeur enregistrée est sans accent)
const NOM_RELATION: Record<string, string> = {
  pere: 'Père', mere: 'Mère', enfant: 'Enfant', conjoint: 'Conjoint', frere: 'Frère', soeur: 'Sœur',
  oncle: 'Oncle', tante: 'Tante', cousin: 'Cousin', cousine: 'Cousine', neveu: 'Neveu', niece: 'Nièce',
  'grand-pere': 'Grand-père', 'grand-mere': 'Grand-mère', 'petit-fils': 'Petit-fils', 'petite-fille': 'Petite-fille',
}
const COTE_REQUIS: string[] = ['grand-pere', 'grand-mere', 'oncle', 'tante', 'cousin', 'cousine']

interface FamilyMember {
  id: string
  numeroH: string
  prenom: string
  nomFamille: string
  genre: 'HOMME' | 'FEMME' | 'AUTRE'
  dateNaissance?: string
  dateDeces?: string
  photo?: string
  relation: 'pere' | 'mere' | 'enfant' | 'conjoint' | 'frere' | 'soeur' | 'oncle' | 'tante' | 'cousin' | 'cousine' | 'grand-pere' | 'grand-mere' | 'neveu' | 'niece'
  generation: string
  isDeceased?: boolean
  parentId?: string
  /** Pour mes enfants : l'autre parent confirmé (la mère, chez un mari à plusieurs épouses) */
  autreParent?: string
  children?: string[]
  isVisible?: boolean
  /** Oncle, tante, cousin(e) : côté du père ou de la mère */
  branche?: 'pere' | 'mere'
  /** Frère / sœur : parents confirmés en commun */
  memePere?: boolean
  memeMere?: boolean
}

interface ArbreGenealogiqueProps {
  userData: UserData
  cercleCounts?: CercleDesRacinesCounts
  treeHidden?: string[]
  onTreeHiddenChange?: (newList: string[]) => void
  onOpenGallery?: () => void
  /** Filtres proposés dans le menu du bouton Zoom (ex. Vivants / Décédés / Tous) */
  filtres?: { valeur: string; options: { cle: string; libelle: string }[]; onChange: (cle: string) => void }
  /** Signaler le décès d'un membre vivant de l'arbre (fiche ouverte en touchant sa case) */
  onSignalerDeces?: (membre: { numeroH: string; prenom: string; nomFamille: string }) => void
  /** « accueil » : l'arbre sur la page d'accueil (Voir plus, Noyau · Galerie · Inspir · Récit).
   *  « complet » : la page de l'arbre complet (nombre de membres, Ajouter, Caisse ; la Mairie est dans l'en-tête de la page). */
  vue?: 'accueil' | 'complet'
}

/** Case encore vide : le titre suffit, on n'écrit pas « Père » une deuxième fois */
const prenomConnu = (prenom?: string) => (!prenom || /^(Grand-)?(père|mère)$/i.test(prenom.trim()) ? '' : prenom)

/** Bouton de l'accueil : le dessin et le nom à part, comme dans la barre des 6 boutons */
function DessinEtNom({ texte }: { texte: string }) {
  const espace = texte.indexOf(' ')
  return (
    <>
      <span className="view-btn-dessin" aria-hidden="true">{texte.slice(0, espace)}</span>
      <span className="view-btn-nom">{texte.slice(espace + 1)}</span>
    </>
  )
}

export function ArbreGenealogique({ userData, cercleCounts, treeHidden = [], onTreeHiddenChange, onOpenGallery, filtres, onSignalerDeces, vue = 'complet' }: ArbreGenealogiqueProps) {
  const { tr } = useTraduction()
  // Pastille sur « Galerie » : photos et vidéos ajoutées par la famille depuis la dernière visite
  const nouveautes = useNouveautes()
  const { t } = useI18n()
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([])
  const [selectedMember, setSelectedMember] = useState<FamilyMember | null>(null)
  const [ajoutEnfant, setAjoutEnfant] = useState(false)
  const [generationFilter, setGenerationFilter] = useState<string>('all')
  const [showStats, setShowStats] = useState(false)
  const [showAddMemberForm, setShowAddMemberForm] = useState(false)
  const [addMemberType, setAddMemberType] = useState<'vivant' | 'defunt' | null>(null)
  const [newMember, setNewMember] = useState({
    prenom: '',
    nomFamille: userData.nomFamille,
    numeroH: '',
    genre: 'HOMME' as 'HOMME' | 'FEMME' | 'AUTRE',
    relation: 'enfant' as RelationAjout,
    cote: '' as '' | 'pere' | 'mere',
    dateNaissance: '',
    dateDeces: '',
    isDeceased: false
  })

  const [recommendations, setRecommendations] = useState<string[]>([])
  const [, setPendingInvitationCount] = useState(0)
  const [spouseTreeModal, setSpouseTreeModal] = useState<{ open: boolean; data: ArbreConjoint | null; loading: boolean; refus?: 'conjoint' | 'erreur'; message?: string; conjoint?: string; titre?: string }>({ open: false, data: null, loading: false })
  // Galerie de la famille du conjoint (ouverte dès que le couple est confirmé)
  const [galerieConjoint, setGalerieConjoint] = useState<{ ouverte: boolean; chargement: boolean; erreur?: string; items: { id: string; url: string; type?: string }[] }>({ ouverte: false, chargement: false, items: [] })
  const [familyDocs, setFamilyDocs] = useState<Record<string, Array<{id: string; type: string; description: string; annee?: string}>>>({})
  const [pendingInvitations, setPendingInvitations] = useState<Invitation[]>([])
  const [newDoc, setNewDoc] = useState({ type: 'naissance', description: '', annee: '' })
  const [showAddDoc, setShowAddDoc] = useState(false)
  // Arbre complet : 40 % sur téléphone, plus grand sur tablette et ordinateur (toujours
  // réduit ensuite s'il ne tient pas en largeur). Accueil : 100 % = tout l'arbre tient à l'écran.
  const [zoomDepart] = useState(() => {
    if (vue === 'accueil') return 1
    const petitCote = Math.min(window.innerWidth, window.innerHeight)
    return petitCote < 600 ? 0.4 : petitCote < 900 ? 0.8 : 1
  })
  const [zoom, setZoom] = useState(zoomDepart)
  // Place disponible pour l'arbre (largeur du cadre ; accueil : aussi la hauteur jusqu'au bas visible)
  const [place, setPlace] = useState({ largeur: 0, hauteur: 0 })
  // Conteneur de l'arbre : l'arbre est toujours centré à l'écran
  const arbreScrollRef = useRef<HTMLDivElement>(null)
  const [showZoomMenu, setShowZoomMenu] = useState(false)
  const zoomMenuRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = arbreScrollRef.current
    if (!el) return
    if (vue !== 'accueil') {
      const suivre = () => {
        const style = getComputedStyle(el)
        const largeur = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        setPlace(p => (Math.abs(p.largeur - largeur) < 1 ? p : { largeur, hauteur: 0 }))
      }
      suivre()
      const ro = new ResizeObserver(suivre)
      ro.observe(el)
      return () => ro.disconnect()
    }
    // La zone de l'accueil qui défile : l'arbre doit tenir dedans, sans pousser
    let zone: HTMLElement | null = el.parentElement
    while (zone && !/auto|scroll/.test(getComputedStyle(zone).overflowY)) zone = zone.parentElement
    const mesurer = () => {
      const style = getComputedStyle(el)
      const largeur = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const haut = el.getBoundingClientRect().top - (zone ? zone.getBoundingClientRect().top - zone.scrollTop : 0)
      // Place totale de l'accueil, moins l'annonce et ses marges : la zone de l'arbre ne
      // prend que sa hauteur utile (l'annonce se place au milieu du reste).
      const accueil = zone?.closest<HTMLElement>('.user-dashboard')
      const annonce = accueil?.querySelector<HTMLElement>('.zone-annonce')
      const marges = annonce ? getComputedStyle(annonce) : null
      // La place gardée autour de l'annonce : bouton message au-dessus, Guide IA en dessous
      const boutons = annonce ? ['::before', '::after'].reduce((total, cote) => total + (parseFloat(getComputedStyle(annonce, cote).minHeight) || 0), 0) : 0
      const dispo = accueil && annonce && marges
        ? accueil.clientHeight - parseFloat(marges.paddingTop) - parseFloat(marges.paddingBottom) - boutons - ((annonce.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0)
        : zone ? zone.clientHeight : window.innerHeight
      // Les cases rétrécissent pour que l'arbre entier reste visible, même sur un écran très court
      const hauteur = window.innerHeight <= 500 && window.innerWidth > window.innerHeight
        ? Math.max(180, window.innerHeight - 110) // téléphone couché : la page défile
        : Math.max(60, dispo - haut - 2)
      setPlace(p => (Math.abs(p.largeur - largeur) < 1 && Math.abs(p.hauteur - hauteur) < 1 ? p : { largeur, hauteur }))
    }
    mesurer()
    const ro = new ResizeObserver(mesurer)
    ro.observe(el)
    if (zone) ro.observe(zone)
    // L'annonce arrive après coup, et l'écran peut tourner : on remesure
    const cadre = zone?.closest('.user-dashboard')
    if (cadre) {
      ro.observe(cadre)
      const annonce = cadre.querySelector('.zone-annonce')
      if (annonce) ro.observe(annonce)
    }
    return () => ro.disconnect()
  }, [vue])

  // Arbre plus large que l'écran : la vue se place sur ma case « VOUS »
  // (sinon au milieu), jamais collée à gauche
  useEffect(() => {
    const el = arbreScrollRef.current
    if (!el) return
    const centrer = () => {
      const vous = el.querySelector('.current-user')
      if (vous) {
        const r = vous.getBoundingClientRect()
        const c = el.getBoundingClientRect()
        el.scrollLeft = Math.max(0, el.scrollLeft + (r.left + r.width / 2) - (c.left + el.clientWidth / 2))
      } else {
        el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
      }
    }
    const id = requestAnimationFrame(centrer)
    return () => cancelAnimationFrame(id)
  }, [zoom, place, familyMembers.length])
  // Un prénom long reste dans sa case : le texte se resserre juste ce qu'il faut
  useLayoutEffect(() => {
    arbreScrollRef.current?.querySelectorAll<SVGTextElement>('.tree-svg text:not([text-anchor])').forEach(texte => {
      texte.removeAttribute('textLength')
      texte.removeAttribute('lengthAdjust')
      const place = 100 // case de 160 : 54 à 58 pour la photo, puis le bord
      if (texte.getComputedTextLength() > place) {
        texte.setAttribute('textLength', String(place))
        texte.setAttribute('lengthAdjust', 'spacingAndGlyphs')
      }
    })
  })
  const navigate = useNavigate()
  // Petits-enfants RÉELS : liens parent-enfant confirmés (cross-comptes), un
  // par enfant G2, chargés depuis /api/parent-child/children-of/:numeroH —
  // remplace l'ancienne génération G3 qui n'était jamais alimentée.
  const [realG3ByParent, setRealG3ByParent] = useState<Record<string, FamilyMember[]>>({})
  // Neveux et nièces : enfants confirmés de ses frères et sœurs confirmés
  const [neveux, setNeveux] = useState<(PersonneLiee & { parentPrenom?: string })[]>([])
  // Famille élargie ajoutée directement et confirmée (oncle, cousine, petit-fils…)
  const [liensDeclares, setLiensDeclares] = useState<{ id: string; relation: string; cote?: 'pere' | 'mere' | null; personne: PersonneLiee }[]>([])
  // Conjoint(e)s de mes enfants, frères et sœurs : visibles par toute la famille
  // (une case simple, sans accès à l'autre famille)
  const [conjointsDe, setConjointsDe] = useState<Record<string, { numeroH: string; prenom?: string; nomFamille?: string; photo?: string; genre?: string; statut?: 'actif' | 'separe' }[]>>({})
  // Conjoint RÉEL confirmé (lien de couple actif) — remplace les champs
  // userData.conjoint* (jamais validés par l'autre personne) quand présent.
  const [realConjoint, setRealConjoint] = useState<{ numeroH: string; prenom: string; nomFamille: string; genre: string; photo?: string } | null>(null)

  // Défunts enregistrés en base (arbre familial côté serveur) — jamais lus du téléphone
  const [defuntsRecus, setDeceasedServeur] = useState<DefuntServeur[]>([])
  const deceasedServeur = useContenuStable(defuntsRecus)
  useEffect(() => {
    if (!userData.numeroH) return
    let annule = false
    const token = localStorage.getItem('token')
    fetch(`${API_BASE}/api/family-tree/tree`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!annule) setDeceasedServeur(data?.success && Array.isArray(data.tree?.deceasedMembers) ? data.tree.deceasedMembers : [])
      })
      .catch(() => { if (!annule) setDeceasedServeur([]) })
    return () => { annule = true }
  }, [userData.numeroH])

  useEffect(() => {
    if (!showZoomMenu) return
    const handleClick = (e: MouseEvent) => {
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) setShowZoomMenu(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [showZoomMenu])

  // Conjoint(e)s des enfants et des frères / sœurs (liens de couple actifs)
  useEffect(() => {
    // Moi (conjoint séparé encore affiché) + enfants, frères et sœurs
    const numeros = [...new Set([userData.numeroH, ...familyMembers
      .filter(m => m.numeroH && !m.numeroH.startsWith('ENF-') && m.numeroH !== userData.numeroH
        && (m.relation === 'enfant' || m.relation === 'frere' || m.relation === 'soeur'))
      .map(m => m.numeroH as string)].filter(Boolean))]
    if (!numeros.length) { setConjointsDe({}); return }
    let annule = false
    const token = localStorage.getItem('token')
    fetch(`${API_BASE}/api/couple/conjoints-de?numeros=${encodeURIComponent(numeros.join(','))}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!annule) setConjointsDe(d?.success ? d.conjoints || {} : {}) })
      .catch(() => {})
    return () => { annule = true }
  }, [familyMembers, userData.numeroH])

  // Arbre de la famille de sa mère (on en est membre) : même fenêtre, sans galerie à part
  const handleViewArbreParent = async (numeroH: string, prenom: string) => {
    if (!numeroH) return
    setSpouseTreeModal({ open: true, data: null, loading: true, titre: tr('Arbre familial de {nom}', { nom: prenom }) })
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/family-tree/arbre-de/${encodeURIComponent(numeroH)}`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json().catch(() => ({}))
      setSpouseTreeModal({ open: true, data: res.ok ? data : null, loading: false, titre: tr('Arbre familial de {nom}', { nom: prenom }),
        refus: res.ok ? undefined : (res.status === 403 ? 'conjoint' : 'erreur'), message: res.ok ? undefined : data?.message })
    } catch {
      setSpouseTreeModal({ open: true, data: null, loading: false })
    }
  }

  const handleViewSpouseTree = async (spouseNumeroH: string) => {
    if (!spouseNumeroH) return
    setGalerieConjoint({ ouverte: false, chargement: false, items: [] })
    setSpouseTreeModal({ open: true, data: null, loading: true, conjoint: spouseNumeroH })
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/family-tree/spouse-tree/${encodeURIComponent(spouseNumeroH)}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json().catch(() => ({}))
      // Refus (séparés, pas son conjoint) : on garde le message du serveur pour l'afficher
      setSpouseTreeModal({ open: true, data: res.ok ? data : null, loading: false, conjoint: spouseNumeroH,
        refus: res.ok ? undefined : (res.status === 403 ? 'conjoint' : 'erreur'), message: res.ok ? undefined : data?.message })
    } catch {
      setSpouseTreeModal({ open: true, data: null, loading: false })
    }
  }

  const ouvrirGalerieConjoint = async () => {
    const conjoint = spouseTreeModal.conjoint
    if (!conjoint) return
    setGalerieConjoint({ ouverte: true, chargement: true, items: [] })
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/family/shared-gallery?conjoint=${encodeURIComponent(conjoint)}`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) setGalerieConjoint({ ouverte: true, chargement: false, items: data.items || [] })
      else setGalerieConjoint({ ouverte: true, chargement: false, items: [], erreur: trHors(data?.message || 'Impossible de charger la galerie.') })
    } catch {
      setGalerieConjoint({ ouverte: true, chargement: false, items: [], erreur: 'Erreur de connexion.' })
    }
  }

  useEffect(() => {
    // Ce chargement est remplacé dès que userData ou les défunts changent : ses
    // réponses arrivées trop tard sont ignorées (sinon frères, sœurs et enfants
    // étaient ajoutés une fois par chargement et apparaissaient en double).
    let annule = false
    // Construire automatiquement l'arbre généalogique selon les conditions remplies
    const autoBuiltTree = buildFamilyTree(userData, deceasedServeur)
      .map(m => (m.id === `user-${userData.numeroH}` ? { ...m, generation: 'G1' } : m))
    setFamilyMembers(autoBuiltTree)

    // Obtenir les recommandations pour compléter l'arbre
    const recs = getTreeCompletionRecommendations(userData)
    setRecommendations(recs)

    // Petits-enfants réels : un enfant (G2) n'apparaît comme parent que si SON
    // propre lien parent-enfant a été confirmé côté backend (pas juste ajouté
    // localement) — donc ce sont de vrais liens validés, pas une supposition.
    const g2Profil = autoBuiltTree
      .filter(m => (m.parentId === `user-${userData.numeroH}` || (m.relation === 'enfant' && m.generation === 'G2')) && m.numeroH)
      .map(m => m.numeroH)
    // Petits-enfants de chaque enfant : enfants du profil ET enfants confirmés
    // (avant : seuls ceux du profil étaient cherchés, donc un grand-parent ne
    // voyait jamais ses petits-enfants confirmés).
    const chargerPetitsEnfants = async (g2NumeroHs: string[]) => {
      const numeros = [...new Set(g2NumeroHs.filter(n => n && n !== 'N/A' && !n.startsWith('ENF-')))]
      if (numeros.length === 0) { if (!annule) setRealG3ByParent({}); return }
      const token = localStorage.getItem('token')
      const results = await Promise.all(numeros.map(async (numeroH) => {
        try {
          const res = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(numeroH)}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          })
          const data = await res.json()
          const kids: FamilyMember[] = (data.success ? data.children : []).map((c: PersonneLiee) => ({
            id: `g3-${c.numeroH}`,
            numeroH: c.numeroH,
            prenom: c.prenom,
            nomFamille: c.nomFamille,
            genre: c.genre,
            dateNaissance: c.dateNaissance,
            dateDeces: c.dateDeces || (c.decede ? 'inconnue' : undefined),
            isDeceased: !!(c.decede || c.dateDeces),
            photo: c.photo,
            relation: 'enfant' as const,
            generation: 'G3',
            parentId: numeroH,
            isVisible: true
          }))
          return [numeroH, kids] as const
        } catch {
          return [numeroH, [] as FamilyMember[]] as const
        }
      }))
      if (annule) return
      const map: Record<string, FamilyMember[]> = {}
      results.forEach(([numeroH, kids]) => { if (kids.length > 0) map[numeroH] = kids })
      setRealG3ByParent(map)
    }

    // Père / Mère / grands-parents / frères-sœurs / conjoint RÉELS (liens
    // confirmés côté backend) — remplacent les entrées locales, qui pour les
    // grands-parents n'étaient QUE des silhouettes jamais alimentées, et pour
    // père/mère/conjoint reflétaient juste ce que l'utilisateur avait tapé
    // dans son profil, jamais validé par l'autre personne.
    // (profil pas encore chargé : rien à demander au serveur)
    if (userData.numeroH) (async () => {
      const token = localStorage.getItem('token')
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {}
      try {
        const [parentsRes, partnerRes] = await Promise.all([
          fetch(`${API_BASE}/api/parent-child/my-parents`, { headers }).then((r): Promise<{ success: boolean; parents?: LienParent[] }> => r.json()).catch((): null => null),
          fetch(`${API_BASE}/api/couple/my-partner`, { headers }).then((r): Promise<{ success: boolean; partner?: PersonneLiee }> => r.json()).catch((): null => null),
        ])

        // /my-parents renvoie des liens (la personne est dans « parent ») ; pour un
        // administrateur, ce sont tous les liens : on garde ceux dont je suis l'enfant
        const realParents: PersonneLiee[] = ((parentsRes?.success ? parentsRes.parents : []) || [])
          .filter(l => l.childNumeroH === userData.numeroH && l.parent?.numeroH)
          .map(l => ({ ...l.parent!, parentType: l.parentType }))
        const toMember = (p: PersonneLiee, relation: FamilyMember['relation'], generation: string, idPrefix: string): FamilyMember => ({
          id: `${idPrefix}-${p.numeroH}`,
          numeroH: p.numeroH,
          prenom: p.prenom,
          nomFamille: p.nomFamille,
          genre: p.genre,
          dateNaissance: p.dateNaissance,
          // Décès confirmé sans date connue : « † décédé·e »
          dateDeces: p.dateDeces || (p.decede ? 'inconnue' : undefined),
          isDeceased: !!(p.decede || p.dateDeces),
          photo: p.photo,
          relation,
          generation,
          isVisible: true
        })

        const newMembers: FamilyMember[] = []

        // Mes enfants réels (liens actifs), y compris les enfants sans compte
        // ajoutés par un parent (bébé, mineur, enfant décédé) — enregistrés en base.
        try {
          const resKids = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(userData.numeroH)}`, { headers })
          const dataKids = await resKids.json()
          for (const kid of ((dataKids.success ? dataKids.children : []) || [])) {
            newMembers.push({ ...toMember(kid, 'enfant', 'G2', 'real-enfant'), parentId: `user-${userData.numeroH}`, autreParent: kid.autreParentNumeroH || undefined })
          }
        } catch { /* ignore */ }
        // Ids des silhouettes locales à retirer précisément (une branche à la fois —
        // jamais toute une génération, sinon une branche encore non confirmée perdrait
        // sa silhouette alors qu'aucune vraie donnée ne la remplace).
        const placeholderIdsToRemove = new Set<string>()
        const localPereId = autoBuiltTree.find(m => m.relation === 'pere')?.id
        const localMereId = autoBuiltTree.find(m => m.relation === 'mere')?.id
        const localGpArr = autoBuiltTree.filter(m => m.relation === 'grand-pere') // [paternel, maternel]
        const localGmArr = autoBuiltTree.filter(m => m.relation === 'grand-mere') // [paternelle, maternelle]

        const perePart = realParents.find(p => p.parentType === 'pere')
        const merePart = realParents.find(p => p.parentType === 'mere')
        if (perePart) { newMembers.push(toMember(perePart, 'pere', 'G0', 'real-pere')); if (localPereId) placeholderIdsToRemove.add(localPereId) }
        if (merePart) { newMembers.push(toMember(merePart, 'mere', 'G0', 'real-mere')); if (localMereId) placeholderIdsToRemove.add(localMereId) }

        // Grands-parents : les parents confirmés de chaque parent confirmé —
        // ordre requis par le rendu : [père du père, mère du père, père de la mère, mère de la mère]
        const branches = ['pere', 'mere'] as const
        const grandParentsFound: { numeroH: string; excludeChild: string; branch: 'pere' | 'mere' }[] = []
        for (let bi = 0; bi < branches.length; bi++) {
          const branch = branches[bi]
          const p = realParents.find(rp => rp.parentType === branch)
          if (!p) continue
          try {
            const res = await fetch(`${API_BASE}/api/parent-child/parents-of/${encodeURIComponent(p.numeroH)}`, { headers })
            const data = await res.json()
            const list: PersonneLiee[] = (data.success ? data.parents : []) || []
            const gp = list.find(g => g.genre === 'HOMME')
            const gm = list.find(g => g.genre === 'FEMME')
            if (gp) { newMembers.push(toMember(gp, 'grand-pere', 'G-1', `real-gp-${branch}`)); if (localGpArr[bi]?.id) placeholderIdsToRemove.add(localGpArr[bi].id); grandParentsFound.push({ numeroH: gp.numeroH, excludeChild: p.numeroH, branch }) }
            if (gm) { newMembers.push(toMember(gm, 'grand-mere', 'G-1', `real-gm-${branch}`)); if (localGmArr[bi]?.id) placeholderIdsToRemove.add(localGmArr[bi].id); grandParentsFound.push({ numeroH: gm.numeroH, excludeChild: p.numeroH, branch }) }
          } catch { /* ignore */ }
        }

        // Oncles/tantes réels : les autres enfants confirmés de chaque grand-parent
        // (frères/sœurs du père ou de la mère), et cousins/cousines : leurs enfants.
        const seenOnclesTantes = new Set<string>()
        for (const gpEntry of grandParentsFound) {
          try {
            const res = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(gpEntry.numeroH)}`, { headers })
            const data = await res.json()
            const kids: PersonneLiee[] = (data.success ? data.children : []) || []
            for (const kid of kids) {
              if (kid.numeroH === gpEntry.excludeChild || seenOnclesTantes.has(kid.numeroH)) continue
              seenOnclesTantes.add(kid.numeroH)
              newMembers.push({ ...toMember(kid, kid.genre === 'FEMME' ? 'tante' : 'oncle', 'G0', 'real-oncle-tante'), branche: gpEntry.branch })

              try {
                const resCousins = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(kid.numeroH)}`, { headers })
                const dataCousins = await resCousins.json()
                const cousins: PersonneLiee[] = (dataCousins.success ? dataCousins.children : []) || []
                for (const cousin of cousins) {
                  newMembers.push({ ...toMember(cousin, cousin.genre === 'FEMME' ? 'cousine' : 'cousin', 'G1', 'real-cousin'), branche: gpEntry.branch })
                }
              } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
        }

        // Frères/sœurs réels : les autres enfants confirmés des mêmes parents
        const seenSiblings = new Set<string>()
        for (const p of realParents) {
          try {
            const res = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(p.numeroH)}`, { headers })
            const data = await res.json()
            const kids: PersonneLiee[] = (data.success ? data.children : []) || []
            for (const kid of kids) {
              if (kid.numeroH === userData.numeroH) continue
              const commun = p.parentType === 'mere' ? { memeMere: true } : { memePere: true }
              if (seenSiblings.has(kid.numeroH)) {
                // Même frère / sœur trouvé(e) par l'autre parent : parents en commun
                const deja = newMembers.find(m => m.id === `real-sib-${kid.numeroH}`)
                if (deja) Object.assign(deja, commun)
                continue
              }
              seenSiblings.add(kid.numeroH)
              newMembers.push({ ...toMember(kid, kid.genre === 'FEMME' ? 'soeur' : 'frere', 'G1', 'real-sib'), ...commun })
            }
          } catch { /* ignore */ }
        }

        // Frères/sœurs liés DIRECTEMENT (utile quand le parent commun est décédé,
        // donc ne peut confirmer aucun lien parent-enfant) — les deux se valident
        // entre eux via /api/sibling/link, sans passer par un parent commun.
        try {
          const res = await fetch(`${API_BASE}/api/sibling/my-siblings`, { headers })
          const data = await res.json()
          const directSiblings: PersonneLiee[] = (data.success ? data.siblings : []) || []
          for (const sib of directSiblings) {
            if (sib.numeroH === userData.numeroH || seenSiblings.has(sib.numeroH)) continue
            seenSiblings.add(sib.numeroH)
            newMembers.push(toMember(sib, sib.genre === 'FEMME' ? 'soeur' : 'frere', 'G1', 'real-sib-direct'))
          }
        } catch { /* ignore */ }

        // Famille élargie ajoutée directement (grands-parents, oncles, cousins…) et
        // confirmée par la personne : un grand-parent va dans sa case s'il n'y en a
        // pas déjà un par les liens parent-enfant ; le reste dans « Famille élargie »
        try {
          const res = await fetch(`${API_BASE}/api/famille-elargie/mes-liens`, { headers })
          const data = await res.json()
          const liens: { id: string; relation: string; cote?: 'pere' | 'mere' | null; personne: PersonneLiee }[] = (data.success ? data.liens : []) || []
          const dejaLa = new Set(newMembers.map(m => m.numeroH))
          const autres: typeof liens = []
          for (const l of liens) {
            if (!l.personne?.numeroH || dejaLa.has(l.personne.numeroH)) continue
            const gp = l.relation === 'grand-pere' ? 'gp' : l.relation === 'grand-mere' ? 'gm' : null
            if (gp && l.cote && !newMembers.some(m => m.id.startsWith(`real-${gp}-${l.cote}-`))) {
              newMembers.push({ ...toMember(l.personne, l.relation as 'grand-pere' | 'grand-mere', 'G-1', `real-${gp}-${l.cote}-decl`), branche: l.cote })
            } else autres.push(l)
            dejaLa.add(l.personne.numeroH)
          }
          if (!annule) setLiensDeclares(autres)
        } catch { /* la famille élargie ajoutée reste en base */ }

        if (annule) return
        chargerPetitsEnfants([...g2Profil, ...newMembers.filter(m => m.relation === 'enfant').map(m => m.numeroH)])
        // Neveux / nièces : enfants confirmés de chaque frère / sœur confirmé(e)
        const fratrie = newMembers.filter(m => (m.relation === 'frere' || m.relation === 'soeur') && m.numeroH)
        Promise.all(fratrie.map(async (sib) => {
          try {
            const r = await fetch(`${API_BASE}/api/parent-child/children-of/${encodeURIComponent(sib.numeroH)}`, { headers })
            const d = await r.json()
            return ((d.success ? d.children : []) as PersonneLiee[]).map(c => ({ ...c, parentPrenom: sib.prenom }))
          } catch { return [] }
        })).then(listes => {
          if (annule) return
          const vus = new Set<string>()
          setNeveux(listes.flat().filter(c => c.numeroH && c.numeroH !== userData.numeroH && !vus.has(c.numeroH) && !!vus.add(c.numeroH)))
        })
        // Enfants déjà liés (confirmés) : plus de conseil « Ajouter vos enfants »
        if (newMembers.some(m => m.relation === 'enfant')) {
          setRecommendations(prev => prev.filter(r => !/vos enfants/i.test(r)))
        }
        if (newMembers.length > 0) {
          setFamilyMembers(prev => {
            const siblingRelationsFound = new Set<FamilyMember['relation']>(newMembers.filter(m => m.relation === 'frere' || m.relation === 'soeur').map(m => m.relation))
            const realNumeroHs = new Set(newMembers.map(m => m.numeroH).filter(Boolean))
            const kept = prev.filter(m => {
              // Les liens confirmés viennent tous de ce chargement : on ne garde
              // jamais ceux d'un chargement précédent (doublons).
              if (m.id.startsWith('real-')) return false
              if (m.id && placeholderIdsToRemove.has(m.id)) return false
              // Frères/sœurs : seules les silhouettes SANS identité (numeroH 'N/A' ou
              // vide) sont retirées — jamais un défunt ou toute autre personne réelle,
              // même de la même relation (ex : un frère décédé reste affiché à côté
              // d'un frère réel confirmé).
              const isPlaceholder = !m.numeroH || m.numeroH === 'N/A'
              if (isPlaceholder && siblingRelationsFound.has(m.relation)) return false
              if (m.numeroH && realNumeroHs.has(m.numeroH)) return false
              return true
            })
            return [...kept, ...newMembers]
          })
        }

        const partner = partnerRes?.success ? partnerRes.partner : null
        setRealConjoint(partner ? {
          numeroH: partner.numeroH, prenom: partner.prenom, nomFamille: partner.nomFamille,
          genre: partner.genre, photo: partner.photo
        } : null)
      } catch { /* silencieux — l'arbre local reste affiché */ }
    })()

    // Invitations de famille en attente pour cet utilisateur (enregistrées en base)
    InvitationManager.getReceivedInvitations()
      .then((received) => {
        const pending = received.filter((inv) => inv.status === 'pending')
        setPendingInvitations(pending)
        setPendingInvitationCount(pending.length)
      })
      .catch((err) => console.error('Invitations:', err))
    return () => { annule = true }
  }, [userData, deceasedServeur])

  // Documents familiaux : enregistrés en base (/api/family-data/documents)
  const familyDataHeaders = (): HeadersInit => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token') || ''}` })
  const groupDocs = (docs: Array<{ id: string; memberNumeroH: string; type: string; description: string; annee?: string }>) => {
    const grouped: Record<string, Array<{ id: string; type: string; description: string; annee?: string }>> = {}
    for (const d of docs) (grouped[d.memberNumeroH] ||= []).push({ id: d.id, type: d.type, description: d.description, annee: d.annee })
    return grouped
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      // Anciens documents gardés seulement dans ce téléphone → envoyés vers la base
      const legacyKey = `family_docs_${userData.numeroH}`
      try {
        const legacy = JSON.parse(localStorage.getItem(legacyKey) || '{}') as Record<string, Array<{ type: string; description: string; annee?: string }>>
        const restants: typeof legacy = {}
        for (const [memberNumeroH, docs] of Object.entries(legacy || {})) {
          for (const d of docs || []) {
            const r = await fetch(`${API_BASE}/api/family-data/documents`, {
              method: 'POST', headers: familyDataHeaders(),
              body: JSON.stringify({ memberNumeroH, type: d.type, description: d.description, annee: d.annee })
            }).then((r): Promise<{ success: boolean }> => r.json()).catch((): null => null)
            if (!r?.success) (restants[memberNumeroH] ||= []).push(d)
          }
        }
        if (Object.keys(restants).length) localStorage.setItem(legacyKey, JSON.stringify(restants))
        else localStorage.removeItem(legacyKey)
      } catch { /* rien à transférer */ }

      try {
        const res = await fetch(`${API_BASE}/api/family-data/documents`, { headers: familyDataHeaders() })
        const data = await res.json()
        if (!cancelled && data.success) setFamilyDocs(groupDocs(data.documents || []))
      } catch (err) {
        console.error('Documents familiaux:', err)
      }
    })()
    return () => { cancelled = true }
  }, [userData.numeroH])

  const addDocToMember = async (memberNumeroH: string) => {
    if (!newDoc.description.trim()) return
    try {
      const res = await fetch(`${API_BASE}/api/family-data/documents`, {
        method: 'POST', headers: familyDataHeaders(),
        body: JSON.stringify({ memberNumeroH, type: newDoc.type, description: newDoc.description.trim(), annee: newDoc.annee.trim() || undefined })
      })
      const data = await res.json()
      if (!data.success) { alert(trHors(data.message) || tr("Le document n'a pas été enregistré. Réessayez.")); return }
      const d = data.document
      setFamilyDocs(prev => ({ ...prev, [memberNumeroH]: [...(prev[memberNumeroH] || []), { id: d.id, type: d.type, description: d.description, annee: d.annee }] }))
      setNewDoc({ type: 'naissance', description: '', annee: '' })
      setShowAddDoc(false)
    } catch {
      alert(tr("Erreur de connexion : le document n'a pas été enregistré. Réessayez."))
    }
  }

  const deleteDocFromMember = async (memberNumeroH: string, docId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/family-data/documents/${docId}`, { method: 'DELETE', headers: familyDataHeaders() })
      const data = await res.json()
      if (!data.success) { alert(trHors(data.message) || tr("La suppression n'a pas été enregistrée.")); return }
      setFamilyDocs(prev => ({ ...prev, [memberNumeroH]: (prev[memberNumeroH] || []).filter(d => d.id !== docId) }))
    } catch {
      alert(tr("Erreur de connexion : la suppression n'a pas été enregistrée."))
    }
  }

  const getGenerationMembers = (generation: string) => {
    if (generation === 'all') return familyMembers
    return familyMembers.filter(member => member.generation === generation)
  }

  const getRelationIcon = (relation: string) => {
    const icons: { [key: string]: string } = {
      pere: '👨',
      mere: '👩',
      enfant: '👶',
      conjoint: '💑',
      frere: '👦',
      soeur: '👧',
      oncle: '👨‍💼',
      tante: '👩‍💼',
      cousin: '👦‍🎓',
      cousine: '👧‍🎓',
      'grand-pere': '👴',
      'grand-mere': '👵'
    }
    return icons[relation] || '👤'
  }

  const resetAddMemberForm = () => {
    setShowAddMemberForm(false)
    setAddMemberType(null)
    setNewMember({
      prenom: '',
      nomFamille: userData.nomFamille,
      numeroH: '',
      genre: 'HOMME',
      relation: 'enfant',
      cote: '',
      dateNaissance: '',
      dateDeces: '',
      isDeceased: false
    })
  }

  const handleAddMember = async () => {
    if (!newMember.numeroH || !newMember.relation) {
      alert(tr("Merci de renseigner le NuméroH et la relation."))
      return
    }
    if (addMemberType !== 'vivant') { resetAddMemberForm(); return }

    const toName = newMember.prenom || newMember.nomFamille || newMember.numeroH
    const token = localStorage.getItem('token')
    const authHeaders: HeadersInit = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }

    // Enfant : lien parent→enfant réel, confirmé par l'enfant (POST /api/parent-child/link)
    if (newMember.relation === 'enfant') {
      try {
        const res = await fetch(`${API_BASE}/api/parent-child/link`, {
          method: 'POST', headers: authHeaders,
          body: JSON.stringify({
            childNumeroH: newMember.numeroH.trim(),
            parentType: userData.genre?.toUpperCase() === 'FEMME' ? 'mere' : 'pere'
          })
        })
        const data = await res.json()
        alert(trHors(data.message || (data.success
          ? tr("Demande envoyée à {nom}. Elle apparaîtra dans son arbre dès qu'il/elle confirme.", { nom: toName })
          : "Erreur lors de l'envoi de la demande.")))
      } catch { alert(tr("Erreur réseau. Vérifiez votre connexion.")) }
      resetAddMemberForm()
      return
    }

    // Père / Mère : demande d'accès réelle, confirmée par le parent (POST /api/family-tree/request-access)
    if (newMember.relation === 'pere' || newMember.relation === 'mere') {
      try {
        const res = await fetch(`${API_BASE}/api/family-tree/request-access`, {
          method: 'POST', headers: authHeaders,
          body: JSON.stringify({
            numeroHPere: newMember.relation === 'pere' ? newMember.numeroH.trim() : undefined,
            numeroHMere: newMember.relation === 'mere' ? newMember.numeroH.trim() : undefined
          })
        })
        const data = await res.json()
        alert(trHors(data.message || (data.success
          ? tr("Demande envoyée à {nom}. Le lien apparaîtra dès sa confirmation.", { nom: toName })
          : "Erreur lors de l'envoi de la demande.")))
      } catch { alert(tr("Erreur réseau. Vérifiez votre connexion.")) }
      resetAddMemberForm()
      return
    }

    // Conjoint : lien de couple réel, confirmé par le partenaire (POST /api/couple/link)
    if (newMember.relation === 'conjoint') {
      try {
        const res = await fetch(`${API_BASE}/api/couple/link`, {
          method: 'POST', headers: authHeaders,
          body: JSON.stringify({ partnerNumeroH: newMember.numeroH.trim() })
        })
        const data = await res.json()
        alert(trHors(data.message || (data.success
          ? tr("Demande envoyée à {nom}. Le lien apparaîtra dès sa confirmation.", { nom: toName })
          : "Erreur lors de l'envoi de la demande.")))
      } catch { alert(tr("Erreur réseau. Vérifiez votre connexion.")) }
      resetAddMemberForm()
      return
    }

    // Frère/sœur : lien direct réel, confirmé par l'autre personne (POST
    // /api/sibling/link) — utile quand le parent commun est décédé (donc ne
    // peut confirmer aucun lien parent-enfant) : les deux se valident entre eux.
    if (newMember.relation === 'frere' || newMember.relation === 'soeur') {
      try {
        const res = await fetch(`${API_BASE}/api/sibling/link`, {
          method: 'POST', headers: authHeaders,
          body: JSON.stringify({ siblingNumeroH: newMember.numeroH.trim() })
        })
        const data = await res.json()
        alert(trHors(data.message || (data.success
          ? tr("Demande envoyée à {nom}. Le lien apparaîtra dès sa confirmation.", { nom: toName })
          : "Erreur lors de l'envoi de la demande.")))
      } catch { alert(tr("Erreur réseau. Vérifiez votre connexion.")) }
      resetAddMemberForm()
      return
    }

    // Famille élargie (grands-parents, oncles, tantes, cousins, neveux, nièces) :
    // ajoutée directement, confirmée par la personne ajoutée (POST /api/famille-elargie/demande)
    try {
      const res = await fetch(`${API_BASE}/api/famille-elargie/demande`, {
        method: 'POST', headers: authHeaders,
        body: JSON.stringify({ numeroH: newMember.numeroH.trim(), relation: newMember.relation, cote: newMember.cote || undefined })
      })
      const data = await res.json().catch(() => ({}))
      alert(trHors(data.message || (res.ok ? tr('Demande envoyée à {nom}.', { nom: toName }) : "Erreur : la demande n'a pas été enregistrée.")))
      if (res.ok && data.success) resetAddMemberForm()
    } catch { alert(tr("Erreur réseau. Vérifiez votre connexion.")) }
  }


  // Helper : forme du carreau selon le genre (Femme = hexagone léger, Homme = rectangle)
  // Hexagone subtil : haut et bas horizontaux, côtés gauche/droit légèrement rentrés (comme sur la maquette)
  const isFemme = (genre?: string) => genre?.toUpperCase() === 'FEMME'
  const hexagonPoints = (x: number, y: number, w: number, h: number) => {
    const inset = w / 10 // léger rentré des côtés (au lieu de w/4)
    return `${x},${y + h / 2} ${x + inset},${y} ${x + w - inset},${y} ${x + w},${y + h / 2} ${x + w - inset},${y + h} ${x + inset},${y + h}`
  }

  const renderNodeShape = (
    genre: 'HOMME' | 'FEMME' | 'AUTRE',
    x: number,
    y: number,
    w: number,
    h: number,
    stroke: string,
    strokeWidth: number,
    fill: string,
    onClick?: () => void,
    extraProps?: Record<string, unknown>
  ) =>
    isFemme(genre) ? (
      <polygon
        points={hexagonPoints(x, y, w, h)}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        onClick={onClick}
        style={{ cursor: onClick ? 'pointer' : undefined }}
        {...extraProps}
      />
    ) : (
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={6}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        onClick={onClick}
        style={{ cursor: onClick ? 'pointer' : undefined }}
        {...extraProps}
      />
    )

  // Helper pour dessiner un nœud personne avec photo + nom complet + NumeroH
  const renderPersonNode = (
    person: Partial<FamilyMember> & { prenom?: string; nomFamille?: string; numeroH?: string; photo?: string; genre?: 'HOMME' | 'FEMME' | 'AUTRE' },
    x: number,
    y: number,
    w: number,
    h: number,
    opts?: { label?: string }
  ) => {
    const fullName = `${person.prenom ?? ''} ${person.nomFamille ?? ''}`.trim() || opts?.label || '—'
    // Case vide : rien à la place du NuméroH (ni tiret ni nom de famille seul)
    const numero = getNumeroHForDisplay(person.numeroH, false)
    const stroke = '#1a8f1a' // emerald-600
    const textDark = '#0f172a' // slate-900
    const textMuted = '#475569' // slate-600

    const photoX = x + 10
    const photoY = y + h / 2
    const textX = x + 60
    const titleY = y + 28
    const nameY = y + 50
    const numY = y + 66

    return (
      <g>
        {renderNodeShape(person.genre || 'HOMME', x, y, w, h, stroke, 3, 'white')}

        {/* Photo circulaire */}
        {person.photo ? (
          <>
            <defs>
              <clipPath id={`clip-${x}-${y}`}>
                <circle cx={photoX + 16} cy={photoY} r={16} />
              </clipPath>
            </defs>
            <image href={photoSure(person.photo)} x={photoX} y={photoY - 16} width={32} height={32} clipPath={`url(#clip-${x}-${y})`} preserveAspectRatio="xMidYMid slice" />
          </>
        ) : (
          <circle cx={photoX + 16} cy={photoY} r={16} fill="#22a722" opacity={0.2} />
        )}

        {/* Textes */}
        <text x={textX} y={titleY} fontSize={12} fontWeight="bold" fill={textDark}>{tr(opts?.label || (person.genre === 'FEMME' ? 'Femme' : 'Homme'))}</text>
        <text x={textX} y={nameY} fontSize={12} fill={textMuted}>{tr(fullName)}</text>
        <text x={textX} y={numY} fontSize={11} fill={stroke} fontWeight="bold">{numero}</text>
      </g>
    )
  }

  // Couleur par genre — bleu pour homme, rose pour femme
  const getGenreColor = (genre?: string) =>
    genre?.toUpperCase() === 'FEMME' ? '#9333ea' : genre?.toUpperCase() === 'HOMME' ? '#1d4ed8' : '#374151'

  // Ouvre le formulaire d'ajout avec la relation pré-remplie
  const openAddForm = (relation: string, cote: '' | 'pere' | 'mere' = '') => {
    // Enfant : fiche simple (prénom, photo…), même sans compte Moftal
    if (relation === 'enfant') { setAjoutEnfant(true); return }
    setShowAddMemberForm(true)
    setAddMemberType('vivant')
    setNewMember(prev => ({ ...prev, relation: relation as typeof prev.relation, cote }))
  }

  // Petit badge "+" dans le coin inférieur droit des cartes vides — n'efface pas la carte existante
  const renderPlusButton = (cx: number, cy: number, label: string, relation: string, cote: '' | 'pere' | 'mere' = '') => (
    <g style={{ cursor: 'pointer' }} onClick={() => openAddForm(relation, cote)}>
      <title>{tr(label)}</title>
      {/* Posé sur le coin bas-droit de la case : ne cache jamais le NuméroH */}
      <circle cx={cx + 68} cy={cy + 42} r={11} fill="#22a722" stroke="white" strokeWidth="2"/>
      <text x={cx + 68} y={cy + 47} textAnchor="middle" fontSize="15" fill="white" fontWeight="bold">+</text>
    </g>
  )

  // Nœud complet avec photo + nom + numéroH + dates + couleur genre
  // Petite case « 💍 Prénom » du conjoint, sous un enfant ou un frère / une sœur
  const renderCaseConjoint = (numeroH: string | undefined, x: number, y: number) => {
    const c = numeroH ? conjointsDe[numeroH]?.[0] : undefined
    if (!c) return null
    const id = `c-cj-${numeroH}`.replace(/[^a-zA-Z0-9-]/g, '')
    const nom = (c.prenom || '').length > 9 ? `${(c.prenom || '').slice(0, 8)}…` : (c.prenom || '')
    const autres = (conjointsDe[numeroH!]?.length || 1) - 1
    return (
      <g>
        <title>{`${c.statut === 'separe' ? tr('Séparé(e)') : tr('Conjoint(e)')} : ${c.prenom || ''} ${c.nomFamille || ''}`.trim()}</title>
        <rect x={x + 4} y={y} width={72} height={22} rx={11} fill={c.statut === 'separe' ? '#f3f4f6' : '#fff7ed'} stroke={c.statut === 'separe' ? '#9ca3af' : '#fb923c'} strokeWidth={1} />
        <circle cx={x + 15} cy={y + 11} r={8} fill="#fed7aa" />
        {c.photo && <image href={photoSure(c.photo)} x={x + 7} y={y + 3} width={16} height={16} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />}
        <defs><clipPath id={id}><circle cx={x + 15} cy={y + 11} r={8} /></clipPath></defs>
        <text x={x + 26} y={y + 15} fontSize={9} fill={c.statut === 'separe' ? '#6b7280' : '#9a3412'} fontWeight="bold">{c.statut === 'separe' ? '💔' : '💍'} {nom}{autres > 0 ? ` +${autres}` : ''}</text>
      </g>
    )
  }

  const renderSVGNode = (
    genre: 'HOMME' | 'FEMME' | 'AUTRE',
    x: number, y: number,
    prenom: string,
    numeroH: string,
    label: string,
    photo: string | undefined,
    dateNaissance: string | undefined,
    dateDeces: string | undefined,
    clipId: string,
    onClick?: () => void
  ) => {
    const color = getGenreColor(genre)
    const w = 160, h = 70
    const cx = x + 26, cy = y + h / 2
    const displayName = (prenom || '—').length > 13 ? (prenom || '—').substring(0, 12) + '…' : (prenom || '—')
    // Enfant sans compte (fiche « ENF-… ») : pas de NuméroH à afficher
    // NuméroH sans son compteur confidentiel — jamais coupé au milieu
    const displayNum = (numeroH || '').startsWith('ENF-') ? tr('Sans compte')
      : getNumeroHForDisplay(numeroH, false)
    return (
      <g style={{ cursor: onClick ? 'pointer' : undefined }} onClick={onClick}>
        {renderNodeShape(genre, x, y, w, h, color, 3, 'white')}
        <defs><clipPath id={clipId}><circle cx={cx} cy={cy} r={16}/></clipPath></defs>
        {photo
          ? <image href={photoSure(photo)} x={cx - 16} y={cy - 16} width={32} height={32} clipPath={`url(#${clipId})`} preserveAspectRatio="xMidYMid slice"/>
          : <circle cx={cx} cy={cy} r={16} fill={color} opacity={0.2}/>
        }
        <text x={x + 58} y={y + 17} fontSize={10} fontWeight="bold" fill={color}>{tr(label)}</text>
        <text x={x + 58} y={y + 30} fontSize={11} fill="#374151" fontWeight="500">{tr(displayName)}</text>
        <text x={x + 58} y={y + 44} fontSize={10} fill={dateDeces || /^DM\d/i.test(String(numeroH || '').trim()) ? '#dc2626' : color} fontWeight="bold">{displayNum}</text>
        {(dateNaissance || dateDeces) && (
          <text x={x + 58} y={y + 59} fontSize={9} fill="#9ca3af">
            {dateDeces
              ? (/^\d{4}/.test(dateDeces) ? `† ${dateDeces.substring(0, 4)}` : tr("† décédé·e"))
              : dateNaissance ? tr("né·e {annee}", { annee: dateNaissance.substring(0, 4) }) : ''}
          </text>
        )}
      </g>
    )
  }

  // Personnes masquées de ma visibilité (je ne les vois plus dans l'arbre)
  const hiddenSet = new Set((treeHidden || []).map(s => String(s).trim()))
  const isHidden = (numeroH: string) => hiddenSet.has(String(numeroH || '').trim())
  // Nom d'une personne masquée (pour la liste « Personnes masquées »)
  const nomMasque = (numeroH: string) => {
    const n = String(numeroH || '').trim()
    const p = familyMembers.find(m => m.numeroH === n) || neveux.find(m => m.numeroH === n)
      || liensDeclares.find(l => l.personne.numeroH === n)?.personne
      || Object.values(conjointsDe).flat().find(c => c.numeroH === n)
    return p ? `${p.prenom || ''} ${p.nomFamille || ''}`.trim() : ''
  }

  // Filtrer les membres visibles : conditions remplies ET non masqués
  const visibleMembers = familyMembers.filter(m => m.isVisible !== false && !isHidden(m.numeroH))
  const filteredMembers = getGenerationMembers(generationFilter).filter(m => m.isVisible !== false && !isHidden(m.numeroH))
  const generations = [...new Set(visibleMembers.map(m => m.generation))].sort()

  // Cercle des racines : compté sur les liens confirmés de l'arbre ; le nombre
  // noté dans le profil ne sert que tant qu'aucun lien n'est confirmé.
  const liensConfirmes = visibleMembers.filter(m => m.id.startsWith('real-'))
  const compter = (f: (m: FamilyMember) => boolean) => liensConfirmes.filter(f).length
  const garder = (reel: number, profil: number) => (reel > 0 ? reel : profil)
  const cercle: CercleDesRacinesCounts | undefined = cercleCounts && {
    nbFreresMere: garder(compter(m => m.relation === 'frere' && !!m.memeMere), cercleCounts.nbFreresMere),
    nbSoeursMere: garder(compter(m => m.relation === 'soeur' && !!m.memeMere), cercleCounts.nbSoeursMere),
    nbFreresPere: garder(compter(m => m.relation === 'frere' && !!m.memePere), cercleCounts.nbFreresPere),
    nbSoeursPere: garder(compter(m => m.relation === 'soeur' && !!m.memePere), cercleCounts.nbSoeursPere),
    nbTantesMaternelles: garder(compter(m => m.relation === 'tante' && m.branche === 'mere'), cercleCounts.nbTantesMaternelles),
    nbTantesPaternelles: garder(compter(m => m.relation === 'tante' && m.branche === 'pere'), cercleCounts.nbTantesPaternelles),
    nbOnclesMaternels: garder(compter(m => m.relation === 'oncle' && m.branche === 'mere'), cercleCounts.nbOnclesMaternels),
    nbOnclesPaternels: garder(compter(m => m.relation === 'oncle' && m.branche === 'pere'), cercleCounts.nbOnclesPaternels),
    nbCousins: garder(compter(m => m.relation === 'cousin'), cercleCounts.nbCousins),
    nbCousines: garder(compter(m => m.relation === 'cousine'), cercleCounts.nbCousines),
    nbFilles: garder(compter(m => m.relation === 'enfant' && m.genre === 'FEMME'), cercleCounts.nbFilles),
    nbGarcons: garder(compter(m => m.relation === 'enfant' && m.genre === 'HOMME'), cercleCounts.nbGarcons),
  }


  // Variables pour le rendu SVG de l'arbre
  // Père / mère confirmés d'abord (jamais cachés derrière une autre case)
  const pereMember = familyMembers.find(m => m.relation === 'pere' && m.id.startsWith('real-')) || familyMembers.find(m => m.relation === 'pere')
  const mereMember = familyMembers.find(m => m.relation === 'mere' && m.id.startsWith('real-')) || familyMembers.find(m => m.relation === 'mere')
  // Conjoint réel confirmé prioritaire sur les champs de profil (jamais validés par l'autre personne)
  // Séparés : il / elle reste dans l'arbre (marqué « séparé·e »), sans aucun accès
  // à sa famille ; s'il a rompu le lien lui-même, il ne le voit plus (serveur).
  const exConjoint = !realConjoint ? (conjointsDe[userData.numeroH] || []).find(c => c.statut === 'separe') || null : null
  const conjointAffiche = realConjoint || (exConjoint ? {
    numeroH: exConjoint.numeroH, prenom: exConjoint.prenom || '', nomFamille: exConjoint.nomFamille || '',
    genre: exConjoint.genre || '', photo: exConjoint.photo
  } : null) || (userData.conjointNumeroH && userData.conjointPrenom ? {
    numeroH: userData.conjointNumeroH, prenom: userData.conjointPrenom, nomFamille: userData.conjointNomFamille,
    genre: userData.conjointGenre, photo: userData.conjointPhoto
  } : null)
  // Accueil : arbre réduit (5 à 7 cases) — le reste est dans « Voir plus ».
  // Père, mère, deux frères / sœurs de mêmes parents, VOUS, puis, pour une
  // personne en couple, son conjoint et un seul enfant.
  const reduit = vue === 'accueil'
  // Séparés : plus d'union en cours, la case reste seulement dans l'arbre complet
  const hasConjoint = !!conjointAffiche && !(reduit && exConjoint)
  // Un homme peut avoir jusqu'à 4 épouses : chacune a sa case, à la suite
  const autresConjoints = hasConjoint && !reduit
    ? (conjointsDe[userData.numeroH] || []).filter(c => c.numeroH !== conjointAffiche?.numeroH && !isHidden(c.numeroH))
    : []
  const g1Mbrs = familyMembers.filter(m => m.generation === 'G-1')
  // Chaque grand-parent à sa place (côté père / côté mère) : d'abord le lien
  // confirmé de cette branche, sinon la case vide de cette branche, sinon un
  // grand-parent défunt sans branche connue. Jamais la même personne deux fois.
  const gpPris = new Set<string>()
  const grandParent = (relation: 'grand-pere' | 'grand-mere', branche: 'pere' | 'mere', idVide: string) => {
    const liste = g1Mbrs.filter(m => m.relation === relation && !gpPris.has(m.id))
    const choisi = liste.find(m => m.id.startsWith(`real-${relation === 'grand-pere' ? 'gp' : 'gm'}-${branche}-`))
      || liste.find(m => m.isDeceased && m.branche === branche)
      || liste.find(m => m.id === idVide && !liste.some(d => d.isDeceased && !d.branche))
      || liste.find(m => m.isDeceased && !m.branche)
      || liste.find(m => m.id === idVide)
    if (choisi) gpPris.add(choisi.id)
    return choisi
  }
  const estRempli = (m?: FamilyMember) => !!m && (m.id.startsWith('real-') || !!m.isDeceased)
  const gpp = grandParent('grand-pere', 'pere', 'grand-pere-paternel-placeholder')
  const gmp = grandParent('grand-mere', 'pere', 'grand-mere-paternelle-placeholder')
  const gpm = grandParent('grand-pere', 'mere', 'grand-pere-maternel-placeholder')
  const gmm = grandParent('grand-mere', 'mere', 'grand-mere-maternelle-placeholder')
  // Case vide : ni « N/A » ni texte de remplacement à la place d'un NuméroH
  // (le compteur après l'espace reste confidentiel : page Identité seulement)
  const numeroAffiche = (m?: { numeroH?: string } | null) => (m && m.numeroH !== 'N/A' ? getNumeroHForDisplay(m.numeroH, false) : '')
  // Défunt : son NuméroHD (DM…) est écrit en rouge, partout dans l'arbre
  const ROUGE_DEFUNT = '#dc2626'
  const estDefunt = (m?: { numeroH?: string; isDeceased?: boolean } | null) =>
    !!m && (!!m.isDeceased || /^DM\d/i.test(String(m.numeroH || '').trim()))
  const couleurNumero = (m: { numeroH?: string; isDeceased?: boolean } | null | undefined, defaut: string) =>
    (estDefunt(m) ? ROUGE_DEFUNT : defaut)

  return (
    <div className={`arbre-genealogique${vue === 'accueil' ? ' arbre-genealogique-accueil' : ''}`}>

      {ajoutEnfant && (
        <AjouterEnfantModal
          user={userData}
          onClose={() => setAjoutEnfant(false)}
          onSaved={(m) => { setAjoutEnfant(false); alert(m); window.location.reload() }}
        />
      )}

      {/* ══ BANNIÈRE INVITATIONS EN ATTENTE ══ */}
      {pendingInvitations.length > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, #fef3c7 0%, #fffbeb 100%)',
          border: '2px solid #f59e0b',
          borderRadius: '12px',
          padding: '16px',
          marginBottom: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 22 }}>🔔</span>
            <strong style={{ color: '#92400e', fontSize: 16 }}>
              {tr(pendingInvitations.length > 1 ? '{n} invitations en attente' : '{n} invitation en attente', { n: pendingInvitations.length })}
            </strong>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendingInvitations.map(inv => (
              <div key={inv.id} style={{
                background: 'white',
                borderRadius: '10px',
                border: '1px solid #fcd34d',
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap'
              }}>
                {/* Avatar de l'invitant */}
                <div style={{
                  width: 48, height: 48, borderRadius: '50%',
                  background: 'linear-gradient(135deg, #22a722, #1a8f1a)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'white', fontWeight: 'bold', fontSize: 18, flexShrink: 0
                }}>
                  {(inv.fromName || '?')[0].toUpperCase()}
                </div>
                {/* Infos */}
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div style={{ fontWeight: 700, color: '#1f2937', fontSize: 15 }}>
                    {inv.fromName}
                  </div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>
                    {tr("NuméroH :")}{" "}<span style={{ fontWeight: 600, color: '#1a8f1a' }}>{inv.fromNumeroH}</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#374151', marginTop: 2 }}>
                    {tr("Vous invite en tant que")}{" "}<span style={{ fontWeight: 700, color: '#d97706' }}>{tr(inv.relation)}</span>
                  </div>
                  {inv.message && (
                    <div style={{ fontSize: 12, color: '#6b7280', fontStyle: 'italic', marginTop: 2 }}>
                      « {inv.message} »
                    </div>
                  )}
                </div>
                {/* Boutons */}
                <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                  <button
                    onClick={async () => {
                      try {
                        await InvitationManager.acceptInvitation(inv.id)
                        window.location.reload()
                      } catch (err) {
                        alert(trHors((err as Error)?.message || "Erreur : la réponse n'a pas été enregistrée."))
                      }
                    }}
                    style={{
                      background: '#22a722', color: 'white', border: 'none',
                      borderRadius: 8, padding: '7px 14px', fontWeight: 700,
                      cursor: 'pointer', fontSize: 13
                    }}
                  >
                    {tr("✅ Accepter")}
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await InvitationManager.declineInvitation(inv.id)
                        window.location.reload()
                      } catch (err) {
                        alert(trHors((err as Error)?.message || "Erreur : la réponse n'a pas été enregistrée."))
                      }
                    }}
                    style={{
                      background: '#ef4444', color: 'white', border: 'none',
                      borderRadius: 8, padding: '7px 14px', fontWeight: 700,
                      cursor: 'pointer', fontSize: 13
                    }}
                  >
                    {tr("❌ Refuser")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* En-tête : un seul rectangle — titre + nombre de membres + Ajouter.
          Sur l'accueil : le titre seul, puis Noyau · Galerie · Inspir · Récit ; le nombre de
          membres et « Voir plus » (l'arbre complet) sont juste en dessous de la carte.
          Sur la page de l'arbre complet : la Caisse de la famille est dans cette carte (la Mairie est dans l'en-tête). */}
      <div className="arbre-header">
        <div className="tree-progress">
          <div className="tree-progress-ligne">
            <span className="tree-progress-titre"><img src="/icones/famille-arbre.svg" alt="" width={27} height={28} className="tree-progress-logo" />{tr("Arbre généalogique")}</span>
          </div>
          {vue !== 'accueil' && <div className="tree-progress-ligne">
            <span className="tree-progress-compte">
              {/* Toucher le nombre ouvre la fenêtre « Aperçu » : nombres + liste des membres */}
              <button
                type="button"
                className="tree-progress-nombre no-touch-target"
                onClick={() => setShowStats(true)}
              >
                {tr(visibleMembers.length > 1 ? '{n} membres' : '{n} membre', { n: visibleMembers.length })} ›
              </button>
              <button
                type="button"
                className="tree-progress-ajouter no-touch-target"
                onClick={() => {
                  setShowAddMemberForm(!showAddMemberForm)
                  setAddMemberType(null)
                }}
              >
                {tr("+ Ajouter")}
              </button>
              <button
                type="button"
                className="tree-progress-ajouter no-touch-target"
                onClick={() => navigate('/probleme')}
              >
                {tr("💰 Caisse")}
              </button>
            </span>
          </div>}

          {vue === 'accueil' && (
            <div className="view-controls view-controls-accueil">
              <button
                className="view-btn no-touch-target"
                onClick={() => navigate('/famille/noyau')}
              >
                <DessinEtNom texte={tr("🧬 Noyau")} />
              </button>
              {onOpenGallery && (
                <button
                  className="view-btn no-touch-target relative"
                  onClick={onOpenGallery}
                >
                  <Pastille className="absolute -top-3 -right-2.5" n={nouveautes.galerie} />
                  <DessinEtNom texte={tr("📷 Galerie")} />
                </button>
              )}
              <button
                className="view-btn no-touch-target"
                onClick={() => navigate('/famille/inspir')}
              >
                <DessinEtNom texte={tr("🤝 Inspir")} />
              </button>
              <button
                className="view-btn no-touch-target relative"
                onClick={() => navigate('/recit')}
              >
                <Pastille className="absolute -top-3 -right-2.5" n={nouveautes.recit} />
                <DessinEtNom texte={tr("📜 Récit")} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Formulaire d'ajout de membre */}
      {showAddMemberForm && (
        <div className="add-member-form">
          <h4>{tr("Ajouter un nouveau membre de la famille")}</h4>

          {/* Choix du type de membre à ajouter */}
          <div className="form-grid">
            <div className="form-group">
              <label>{tr("Que souhaitez-vous ajouter ?")}</label>
              <div className="add-member-type-buttons" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button
                  type="button"
                  className={`view-btn ${addMemberType === 'vivant' ? 'active' : ''}`}
                  onClick={() => setAddMemberType('vivant')}
                >
                  {tr("👤 Ajouter un vivant")}
                </button>
                <button
                  type="button"
                  className={`view-btn ${addMemberType === 'defunt' ? 'active' : ''}`}
                  onClick={() => {
                    setShowAddMemberForm(false)
                    setAddMemberType(null)
                    navigate('/defunt')
                  }}
                >
                  {tr("🕊️ Ajouter un défunt")}
                </button>
              </div>
            </div>
          </div>

          {/* Formulaire pour inviter un vivant */}
          {addMemberType === 'vivant' && (
            <>
              <div className="form-grid">
                <div className="form-group">
                  <label>{tr("Personne à inviter *")}</label>
                  <ChampPersonne
                    value={newMember.numeroH}
                    onChange={(numeroH) => setNewMember(prev => ({ ...prev, numeroH }))}
                    onPasDeCompte={() => { setShowAddMemberForm(false); setAddMemberType(null); setAjoutEnfant(true) }}
                  />
                </div>

                <div className="form-group">
                  <label>{tr("Relation souhaitée *")}</label>
                  <select
                    value={newMember.relation}
                    onChange={(e) => setNewMember({...newMember, relation: e.target.value as typeof newMember.relation})}
                  >
                    <option value="">{tr("Sélectionner une relation")}</option>
                    <option value="pere">{tr("Père")}</option>
                    <option value="mere">{tr("Mère")}</option>
                    <option value="enfant">{tr("Enfant")}</option>
                    <option value="conjoint">{tr("Conjoint(e)")}</option>
                    <option value="frere">{tr("Frère")}</option>
                    <option value="soeur">{tr("Sœur")}</option>
                    <optgroup label={tr("Famille élargie")}>
                      <option value="grand-pere">{tr("Grand-père")}</option>
                      <option value="grand-mere">{tr("Grand-mère")}</option>
                      <option value="oncle">{tr("Oncle")}</option>
                      <option value="tante">{tr("Tante")}</option>
                      <option value="cousin">{tr("Cousin")}</option>
                      <option value="cousine">{tr("Cousine")}</option>
                      <option value="neveu">{tr("Neveu")}</option>
                      <option value="niece">{tr("Nièce")}</option>
                    </optgroup>
                  </select>
                  <p style={{ fontSize: 12, color: '#888', marginTop: 6 }}>
                    {tr("Vous pouvez ajouter toute votre famille vous-même. Chaque personne vivante reçoit la demande et la confirme ; elle apparaît dans votre arbre dès sa confirmation. Pour une personne décédée, utilisez « Ajouter un défunt » : elle entre directement dans l'arbre.")}
                  </p>
                </div>

                {COTE_REQUIS.includes(newMember.relation) && (
                  <div className="form-group">
                    <label>{tr("De quel côté ? *")}</label>
                    <select value={newMember.cote} onChange={(e) => setNewMember({ ...newMember, cote: e.target.value as '' | 'pere' | 'mere' })}>
                      <option value="">{tr("Choisir")}</option>
                      <option value="pere">{tr("Famille de mon père")}</option>
                      <option value="mere">{tr("Famille de ma mère")}</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="form-actions">
                <button 
                  className="btn-submit"
                  onClick={handleAddMember}
                  disabled={!newMember.numeroH || !newMember.relation || (COTE_REQUIS.includes(newMember.relation) && !newMember.cote)}
                >
                  {tr("Envoyer l'invitation")}
                </button>
                <button 
                  className="btn-cancel"
                  onClick={() => {
                    setShowAddMemberForm(false)
                    setAddMemberType(null)
                  }}
                >
                  {tr("Annuler")}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Vue arbre généalogique : couleurs par genre, dates, boutons "+" */}

      {/* ── Accueil : le nombre de membres suivi de « Voir plus » (l'arbre complet), au milieu ── */}
      {reduit && (
        <div className="arbre-voir-plus">
          <span>{tr(visibleMembers.length > 1 ? '{n} membres' : '{n} membre', { n: visibleMembers.length })}</span>
          <button
            type="button"
            className="tree-progress-voir-plus no-touch-target"
            onClick={() => navigate('/famille', { state: { tab: 'heritage' } })}
          >
            {tr("Voir plus ›")}
          </button>
        </div>
      )}

      {/* ── Zoom : au-dessus de l'arbre, à droite (arbre complet seulement) ── */}
      {!reduit && <div ref={zoomMenuRef} className="arbre-zoom relative flex items-center justify-end mb-1">
        <button
          type="button"
          onClick={() => setShowZoomMenu(v => !v)}
          className="no-touch-target shrink-0 h-7 px-3 rounded-full border border-gray-200 bg-white text-xs font-semibold text-gray-900 shadow-sm active:bg-gray-50"
        >
          {tr("🔍 Zoom (")}{Math.round(zoom * 100)}%)
        </button>
        {showZoomMenu && (
          <div className="absolute right-0 top-8 z-20 text-left flex flex-col gap-2 p-2 rounded-xl border border-gray-200 bg-white shadow-lg">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-bold text-gray-400 uppercase">{tr("Zoom")}</span>
              <button
                type="button"
                onClick={() => setShowZoomMenu(false)}
                aria-label={tr("Fermer")}
                className="w-6 h-6 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 text-sm leading-none"
              >✕</button>
            </div>
            <div className="inline-flex items-center rounded-full border border-gray-200 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => setZoom(z => Math.max(0.25, +(z - 0.1).toFixed(1)))}
                className="w-9 h-9 shrink-0 flex items-center justify-center text-gray-600 font-bold text-lg leading-none active:bg-gray-100"
              >−</button>
              <span className="px-2 min-w-[44px] shrink-0 text-center text-xs font-bold text-gray-700">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom(z => Math.min(2.0, +(z + 0.1).toFixed(1)))}
                className="w-9 h-9 shrink-0 flex items-center justify-center text-emerald-600 font-bold text-lg leading-none active:bg-gray-100"
              >+</button>
            </div>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              className="shrink-0 h-9 px-3 rounded-full border border-gray-200 bg-white text-xs font-semibold text-gray-600 shadow-sm active:bg-gray-50"
            >{tr("↺ Normal")}</button>
            <button
              type="button"
              onClick={() => setZoom(zoomDepart)}
              className="shrink-0 h-9 px-3 rounded-full border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 shadow-sm active:bg-blue-100"
            >{tr("🔍 Vue globale")}</button>
            {filtres && (
              <>
                <span className="text-[11px] font-bold text-gray-400 uppercase px-1 pt-1">{tr("Afficher")}</span>
                {filtres.options.map(o => (
                  <button key={o.cle} type="button" onClick={() => { filtres.onChange(o.cle); setShowZoomMenu(false) }}
                    className={`shrink-0 h-9 px-3 rounded-full border text-xs font-semibold shadow-sm text-left ${filtres.valeur === o.cle ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-gray-600 border-gray-200 active:bg-gray-50'}`}>
                    {filtres.valeur === o.cle ? '✓ ' : ''}{tr(o.libelle)}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>}

      <div ref={arbreScrollRef} className={`tree-view-horizontal${reduit ? ' tree-view-accueil' : ''}`} style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '78vh' }}>
       {(() => {
        // ── Constantes de mise en page ──
        // PG = gap entre père et mère (>= NW+NGAP=200 pour que les grands-parents ne se chevauchent pas)
        const NW = 160, NH = 70, NGAP = 40, PG = reduit ? 200 : 400

        // ── Fratrie G1 ──
        const fratrieConnue = familyMembers.filter(
          m => (m.relation === 'frere' || m.relation === 'soeur') &&
               m.generation === 'G1' &&
               m.parentId !== `user-${userData.numeroH}` &&
               m.isVisible !== false && !isHidden(m.numeroH)
        )
        // Demi-frères / demi-sœurs : reliés seulement au parent commun.
        // (On ne les distingue que si mon père ET ma mère sont confirmés.)
        const deuxParents = !!pereMember?.id.startsWith('real-') && !!mereMember?.id.startsWith('real-')
        const coteDemi = (m: FamilyMember): 'pere' | 'mere' | null =>
          !deuxParents ? null : m.memePere && !m.memeMere ? 'pere' : m.memeMere && !m.memePere ? 'mere' : null
        // Accueil : deux frères / sœurs de mêmes parents au plus (liens confirmés
        // des deux côtés d'abord) ; les demi-frères / sœurs sont dans « Voir plus »
        const g1Siblings = reduit
          ? fratrieConnue.filter(m => coteDemi(m) === null)
              .sort((a, b) => Number(!!(b.memePere && b.memeMere)) - Number(!!(a.memePere && a.memeMere)))
              .slice(0, 2)
          : fratrieConnue
        // Cases encore vides (« + ») : l'accueil en garde toujours deux pour la fratrie
        const fratrieVide: ('frere' | 'soeur')[] = g1Siblings.length === 0 ? ['frere', 'soeur']
          : reduit && g1Siblings.length === 1 ? [g1Siblings[0].relation === 'frere' ? 'soeur' : 'frere'] : []
        const demiPere = g1Siblings.filter(m => coteDemi(m) === 'pere')
        const demiMere = g1Siblings.filter(m => coteDemi(m) === 'mere')
        const pleins = g1Siblings.filter(m => coteDemi(m) === null)
        // À gauche : demi par le père, puis frères et sœurs de mêmes parents, puis VOUS ;
        // les demi par la mère vont tout à droite (après les conjoints)
        const fratrieGauche = [...demiPere, ...pleins]
        const g1SibSlots = fratrieGauche.length + fratrieVide.length
        const nbConjointsG1 = hasConjoint ? 1 + autresConjoints.length : 0
        const g1Total = g1SibSlots + 1 + nbConjointsG1 + demiMere.length
        const vousG1Idx = g1SibSlots
        const demiMereIdx0 = vousG1Idx + 1 + nbConjointsG1

        // ── Enfants G2 ──
        // Plusieurs épouses : chaque enfant descend de SA mère (épouse 1, 2, 3, 4)
        const epousesNumeros = hasConjoint ? [conjointAffiche?.numeroH || '', ...autresConjoints.map(c => c.numeroH)] : []
        // -1 : l'autre parent est connu mais n'est pas mon conjoint (autre union) →
        // l'enfant descend de moi seul, jamais du conjoint affiché
        const indexMere = (m: FamilyMember) => {
          if (!m.autreParent) return 0
          if (!hasConjoint) return 0
          const j = epousesNumeros.indexOf(m.autreParent)
          return j >= 0 ? j : -1
        }
        const enfantsConnus = familyMembers.filter(
          m => (m.parentId === `user-${userData.numeroH}` ||
                (m.relation === 'enfant' && m.generation === 'G2')) &&
               m.isVisible !== false && !isHidden(m.numeroH)
        ).map((m, i) => ({ m, i })).sort((a, b) => indexMere(a.m) - indexMere(b.m) || a.i - b.i).map(e => e.m)
        // Accueil : seulement le premier enfant enregistré (le serveur donne les
        // enfants confirmés du plus récent au plus ancien : le premier est le dernier)
        const enfantsConfirmes = enfantsConnus.filter(m => m.id.startsWith('real-'))
        const premierEnfant = enfantsConfirmes[enfantsConfirmes.length - 1] || enfantsConnus[0]
        const g2Members = !reduit ? enfantsConnus : premierEnfant ? [premierEnfant] : []
        // Sans enfant : cases vides « + » ; à l'accueil, une seule, et aucune sans conjoint
        const g2Vides = g2Members.length > 0 ? 0 : !reduit ? 2 : hasConjoint ? 1 : 0
        const g2Slots = g2Members.length + g2Vides

        // ── G3 : Petits-enfants RÉELS (liens confirmés) — un groupe par vrai parent G2 ──
        const hasG3 = !reduit && Object.values(realG3ByParent).some(arr => arr.length > 0)

        // ── Largeur SVG — s'adapte au nombre réel de membres ──
        const g1RowW = g1Total * NW + (g1Total - 1) * NGAP
        const g2RowW = g2Slots * NW + (g2Slots - 1) * NGAP
        const hasGP = !reduit && familyMembers.some(m => m.generation === 'G-1')
        const MARGIN = reduit ? 14 : 80
        // Avec PG=280 et NW=160, les grands-parents ont besoin de SVG_W >= 800
        // Rangée des petits-enfants : chaque groupe sous son parent, séparé du suivant
        const g3Groupes = g2Members.map(p => ((hasG3 && p.numeroH && realG3ByParent[p.numeroH]) || []).filter(k => !isHidden(k.numeroH)).length).filter(n => n > 0)
        const g3RowW = g3Groupes.reduce((w, n) => w + n * NW + (n - 1) * NGAP, 0) + Math.max(0, g3Groupes.length - 1) * NGAP
        const SVG_W = Math.max(g1RowW + 2 * MARGIN, g2RowW + 2 * MARGIN, g3RowW + 2 * MARGIN, hasGP ? 1100 : reduit ? 0 : 600)
        // ── Hauteur SVG — grandit si G3 (petits-enfants) existe ──
        // Marge sous la dernière rangée (cases des conjoints comprises) : rien n'est coupé
        const SVG_H = hasG3 ? 720 : g2Slots > 0 ? (reduit ? 572 : 600) : reduit ? 444 : 460
        // Sans grands-parents, la bande du haut (y < 160) est vide : on la coupe
        // pour que l'arbre commence juste sous la ligne du dessus.
        const SVG_TOP = hasGP ? 0 : 184

        // ── G1 : centré sur SVG_W ──
        const g1StartX = Math.round((SVG_W - g1RowW) / 2)
        const g1Xs = Array.from({ length: g1Total }, (_, i) => g1StartX + i * (NW + NGAP))
        const g1BarL = g1Xs[demiPere.length] + NW / 2
        // La barre des enfants de mes parents ne couvre que la fratrie et VOUS :
        // un conjoint n'est relié qu'à son époux / épouse, jamais aux parents.
        const g1BarR = g1Xs[vousG1Idx] + NW / 2
        const g1CenterX = Math.round((g1BarL + g1BarR) / 2)   // centre de la fratrie

        // ── VOUS et conjoint ──
        const vousX = g1Xs[vousG1Idx]
        const vousMidX = vousX + NW / 2
        const conjX = hasConjoint ? g1Xs[vousG1Idx + 1] : -1
        const conjMidX = hasConjoint ? conjX + NW / 2 : vousMidX
        // downX = point de descente vers G2 (entre VOUS et conjoint)
        // Plusieurs épouses : une seule ligne part du mari vers une barre, puis une
        // descente droite vers chaque épouse ; chaque enfant descend de sa mère.
        const plusieursEpouses = hasConjoint && autresConjoints.length > 0
        const downX = plusieursEpouses ? conjMidX : hasConjoint ? Math.round((vousMidX + conjMidX) / 2) : vousMidX
        const barreEpousesY = 330
        const departEpousesX = vousX + NW - 20

        // ── G0 : père et mère centrés exactement sur g1CenterX ──
        //   gap entre père droit et mère gauche = PG
        //   milieu = g1CenterX  →  pX = g1CenterX - NW - PG/2  |  mX = g1CenterX + PG/2
        const pX = g1CenterX - NW - Math.round(PG / 2)
        const mX = g1CenterX + Math.round(PG / 2)
        // pmMidX = milieu exact de la barre horizontale père↔mère = g1CenterX
        const pmMidX = g1CenterX

        // ── G-1 : grands-parents symétriques autour du père et de la mère ──
        //   La verticale depuis le couple paternel tombe sur le centre du père (pX + NW/2)
        //   gppX est à gauche, gmpX à droite, séparés par NGAP, centré sur pX + NW/2
        const pMidX = pX + NW / 2    // centre du père → verticale paternelle
        const mMidX = mX + NW / 2    // centre de la mère → verticale maternelle
        const gppX = Math.round(pMidX - NGAP / 2 - NW)   // grand-père paternel
        const gmpX = Math.round(pMidX + NGAP / 2)         // grand-mère paternelle
        const gpmX = Math.round(mMidX - NGAP / 2 - NW)   // grand-père maternel
        const gmmX = Math.round(mMidX + NGAP / 2)         // grand-mère maternelle

        // ── G2 : centré sous VOUS (downX), pas sous SVG_W — sinon les grands-
        //   parents élargissent le canevas et les enfants se retrouvent décalés,
        //   avec des lignes qui semblent "couper" sous un autre nœud (ex: Sœur).
        //   Bloqué entre les marges pour ne jamais sortir du canevas SVG (sinon
        //   la génération G2 est carrément coupée hors du viewBox, donnant
        //   l'impression d'un arbre séparé en deux, sans aucune liaison visible).
        const g2StartXIdeal = Math.round(downX - g2RowW / 2)
        const g2StartX = Math.min(Math.max(g2StartXIdeal, MARGIN), SVG_W - MARGIN - g2RowW)
        let g2Xs = Array.from({ length: g2Slots }, (_, i) => g2StartX + i * (NW + NGAP))
        // Enfants des autres épouses : un groupe sous chaque mère, relié à elle
        type GroupeMere = { j: number; departX: number; departY: number; debut: number; fin: number }
        const groupesMeres: GroupeMere[] = []
        if (g2Members.length > 0 && (plusieursEpouses || g2Members.some(m => indexMere(m) < 0))) {
          const xs: number[] = []
          let curseur = MARGIN
          let i = 0
          while (i < g2Members.length) {
            const j = indexMere(g2Members[i])
            let fin = i
            while (fin + 1 < g2Members.length && indexMere(g2Members[fin + 1]) === j) fin++
            const n = fin - i + 1
            const largeur = n * NW + (n - 1) * NGAP
            const departX = j < 0 ? vousMidX : !plusieursEpouses ? downX : (g1Xs[vousG1Idx + 1 + j] ?? conjX) + NW / 2
            const departY = j < 0 || plusieursEpouses ? 420 : 385
            const debutX = Math.max(Math.round(departX - largeur / 2), curseur)
            for (let k = 0; k < n; k++) xs.push(debutX + k * (NW + NGAP))
            groupesMeres.push({ j, departX, departY, debut: i, fin })
            curseur = debutX + largeur + NGAP
            i = fin + 1
          }
          g2Xs = xs
        }
        const g2BarL = Math.min(...g2Xs.map(x => x + NW / 2), downX)
        const g2BarR = Math.max(...g2Xs.map(x => x + NW / 2), downX)

        // ── G3 : chaque groupe de petits-enfants reste sous SON vrai parent ──
        //   (avant : un seul point moyen entre tous les enfants G2, donnant
        //   l'impression que les petits-enfants du bas ne rejoignaient personne)
        type G3Group = { parentNumeroH: string; parentCenterX: number; children: FamilyMember[]; xs: number[] }
        const g3Groups: G3Group[] = []
        {
          let cursorX = MARGIN
          for (let i = 0; i < g2Members.length && i < g2Xs.length; i++) {
            const parent = g2Members[i]
            const kids = ((hasG3 && parent.numeroH && realG3ByParent[parent.numeroH]) || []).filter(k => !isHidden(k.numeroH))
            if (kids.length === 0) continue
            const groupW = kids.length * NW + (kids.length - 1) * NGAP
            const parentCenterX = g2Xs[i] + NW / 2
            const startX = Math.max(Math.round(parentCenterX - groupW / 2), cursorX)
            const xs = Array.from({ length: kids.length }, (_, k) => startX + k * (NW + NGAP))
            g3Groups.push({ parentNumeroH: parent.numeroH, parentCenterX, children: kids, xs })
            cursorX = startX + groupW + NGAP
          }
          // Recale tout le bloc vers la gauche si besoin pour ne jamais sortir du viewBox SVG
          const lastGroup = g3Groups[g3Groups.length - 1]
          if (lastGroup) {
            const rightEdge = lastGroup.xs[lastGroup.xs.length - 1] + NW
            const overflow = rightEdge - (SVG_W - MARGIN)
            if (overflow > 0) {
              const shift = Math.min(overflow, Math.max(0, g3Groups[0].xs[0] - MARGIN))
              if (shift > 0) g3Groups.forEach(g => { g.xs = g.xs.map(x => x - shift) })
            }
          }
        }

        // ── G0 : oncles et tantes dans leur case, à côté du père (côté père) ou
        //   de la mère (côté mère), reliés à leurs parents (les grands-parents).
        //   Vivants confirmés, défunts déclarés et liens ajoutés directement.
        type CaseOncle = { cle: string; numeroH: string; prenom: string; genre: 'HOMME' | 'FEMME' | 'AUTRE'; photo?: string; dateNaissance?: string; dateDeces?: string; relation: 'oncle' | 'tante'; membre?: FamilyMember }
        const onclesDe = (cote: 'pere' | 'mere'): CaseOncle[] => {
          const vus = new Set<string>()
          const liste: CaseOncle[] = []
          if (reduit) return liste
          for (const m of visibleMembers) {
            if ((m.relation !== 'oncle' && m.relation !== 'tante') || m.branche !== cote || !(m.id.startsWith('real-') || m.isDeceased)) continue
            if (vus.has(m.numeroH)) continue
            vus.add(m.numeroH)
            liste.push({ cle: m.id, numeroH: m.numeroH, prenom: m.prenom, genre: m.genre, photo: m.photo, dateNaissance: m.dateNaissance, dateDeces: m.dateDeces || (m.isDeceased ? '†' : undefined), relation: m.relation, membre: m })
          }
          for (const l of liensDeclares) {
            if ((l.relation !== 'oncle' && l.relation !== 'tante') || l.cote !== cote || isHidden(l.personne.numeroH) || vus.has(l.personne.numeroH)) continue
            vus.add(l.personne.numeroH)
            liste.push({ cle: `decl-${l.id}`, numeroH: l.personne.numeroH, prenom: l.personne.prenom, genre: l.relation === 'tante' ? 'FEMME' : 'HOMME', photo: l.personne.photo, dateNaissance: l.personne.dateNaissance, dateDeces: l.personne.dateDeces || (l.personne.decede ? '†' : undefined), relation: l.relation })
          }
          return liste
        }
        const onclesPere = onclesDe('pere')
        const onclesMere = onclesDe('mere')
        const oncPereXs = onclesPere.map((_, i) => pX - (i + 1) * (NW + NGAP))
        const oncMereXs = onclesMere.map((_, i) => mX + (i + 1) * (NW + NGAP))
        // Rien ne dépasse du dessin : parents, grands-parents et oncles / tantes compris
        const gauches = [pX, ...(hasGP ? [gppX] : []), ...oncPereXs]
        const droites = [mX + NW, ...(hasGP ? [gmmX + NW] : []), ...oncMereXs.map(x => x + NW), ...(g2Xs.length ? [g2Xs[g2Xs.length - 1] + NW] : [])]
        const minX = Math.min(MARGIN, ...gauches)
        const decalage = MARGIN - minX
        const maxDroite = Math.max(SVG_W - MARGIN, ...droites)
        const SVG_WT = SVG_W + decalage + (maxDroite - (SVG_W - MARGIN))
        const hasOncles = onclesPere.length + onclesMere.length > 0
        const SVG_TOP_T = hasGP ? 0 : hasOncles ? 150 : SVG_TOP
        const SVG_VISIBLE_HT = SVG_H - SVG_TOP_T
        // Accueil : l'arbre entier tient dans la place disponible, centré ; le zoom part de là.
        // Tablette, ordinateur : il grandit pour remplir l'écran (2,2 fois au plus)
        // Arbre complet, vue globale : un petit arbre se resserre un peu pour tenir en entier
        const echelle = !reduit
          ? (zoom === zoomDepart && place.largeur ? Math.min(zoom, Math.max(0.3, place.largeur / SVG_WT)) : zoom)
          : zoom * Math.min(2.2, (place.largeur || 320) / SVG_WT, (place.hauteur || 320) / SVG_VISIBLE_HT)
        const caseOncle = (o: CaseOncle, x: number) => renderSVGNode(
          o.genre, x, 190, o.prenom, o.numeroH, o.relation === 'tante' ? 'Tante' : 'Oncle',
          o.photo, o.dateNaissance, o.dateDeces, `c-onc-${o.cle}`.replace(/[^a-zA-Z0-9-]/g, ''),
          o.membre ? () => setSelectedMember(o.membre || null) : undefined
        )

        return (
        <svg className="tree-svg" width={SVG_WT * echelle} height={SVG_VISIBLE_HT * echelle} viewBox={`0 ${SVG_TOP_T} ${SVG_WT} ${SVG_VISIBLE_HT}`} style={{ display: 'block', margin: '0 auto' }}>
         <g transform={`translate(${decalage},0)`}>
          {/* ── G0 : oncles et tantes (côté père à gauche, côté mère à droite) ── */}
          {onclesPere.length > 0 && (
            <g className="oncles-pere">
              <line x1={pMidX} y1={170} x2={oncPereXs[oncPereXs.length - 1] + NW / 2} y2={170} stroke="#1a8f1a" strokeWidth={2}/>
              {!hasGP && <line x1={pMidX} y1={170} x2={pMidX} y2={190} stroke="#1a8f1a" strokeWidth={2}/>}
              {onclesPere.map((o, i) => (
                <g key={o.cle}>
                  <line x1={oncPereXs[i] + NW / 2} y1={170} x2={oncPereXs[i] + NW / 2} y2={190} stroke="#1a8f1a" strokeWidth={2}/>
                  {caseOncle(o, oncPereXs[i])}
                </g>
              ))}
            </g>
          )}
          {onclesMere.length > 0 && (
            <g className="oncles-mere">
              <line x1={mMidX} y1={170} x2={oncMereXs[oncMereXs.length - 1] + NW / 2} y2={170} stroke="#1a8f1a" strokeWidth={2}/>
              {!hasGP && <line x1={mMidX} y1={170} x2={mMidX} y2={190} stroke="#1a8f1a" strokeWidth={2}/>}
              {onclesMere.map((o, i) => (
                <g key={o.cle}>
                  <line x1={oncMereXs[i] + NW / 2} y1={170} x2={oncMereXs[i] + NW / 2} y2={190} stroke="#1a8f1a" strokeWidth={2}/>
                  {caseOncle(o, oncMereXs[i])}
                </g>
              ))}
            </g>
          )}
          {/* ── G-1 : Grands-parents ── */}
          {hasGP && (
            <g className="generation-g-1">
              {renderNodeShape((gpp?.genre) || 'HOMME', gppX, 40, NW, NH, '#A0522D', 3, 'white', () => setSelectedMember(gpp || null))}
              <circle cx={gppX+26} cy={75} r={20} fill="#A0522D" opacity="0.25"/>
              {photoSure(gpp?.photo) && <image href={photoSure(gpp?.photo)} x={gppX+6} y={55} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-gpp)"/>}
              <defs><clipPath id="c-gpp"><circle cx={gppX+26} cy={75} r={20}/></clipPath></defs>
              <text x={gppX+54} y={66} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Grand-père")}</text>
              <text x={gppX+54} y={80} fontSize={11} fill="#555">{gpp?.isDeceased ? '† ' : ''}{prenomConnu(gpp?.prenom)}</text>
              <text x={gppX+54} y={94} fontSize={10} fill={couleurNumero(gpp, '#A0522D')} fontWeight="bold">{numeroAffiche(gpp)}</text>
              <line x1={gppX+NW} y1={75} x2={gmpX} y2={75} stroke="#1a8f1a" strokeWidth={2}/>

              {renderNodeShape((gmp?.genre) || 'FEMME', gmpX, 40, NW, NH, '#A0522D', 3, 'white', () => setSelectedMember(gmp || null))}
              <circle cx={gmpX+26} cy={75} r={20} fill="#A0522D" opacity="0.25"/>
              {photoSure(gmp?.photo) && <image href={photoSure(gmp?.photo)} x={gmpX+6} y={55} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-gmp)"/>}
              <defs><clipPath id="c-gmp"><circle cx={gmpX+26} cy={75} r={20}/></clipPath></defs>
              <text x={gmpX+54} y={66} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Grand-mère")}</text>
              <text x={gmpX+54} y={80} fontSize={11} fill="#555">{gmp?.isDeceased ? '† ' : ''}{prenomConnu(gmp?.prenom)}</text>
              <text x={gmpX+54} y={94} fontSize={10} fill={couleurNumero(gmp, '#A0522D')} fontWeight="bold">{numeroAffiche(gmp)}</text>
              {/* Verticale couple paternel → père G0 : au centre du gap entre gpp et gmp */}
              <line x1={pMidX} y1={75} x2={pMidX} y2={190} stroke="#1a8f1a" strokeWidth={2}/>

              {renderNodeShape((gpm?.genre) || 'HOMME', gpmX, 40, NW, NH, '#A0522D', 3, 'white', () => setSelectedMember(gpm || null))}
              <circle cx={gpmX+26} cy={75} r={20} fill="#A0522D" opacity="0.25"/>
              {photoSure(gpm?.photo) && <image href={photoSure(gpm?.photo)} x={gpmX+6} y={55} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-gpm)"/>}
              <defs><clipPath id="c-gpm"><circle cx={gpmX+26} cy={75} r={20}/></clipPath></defs>
              <text x={gpmX+54} y={66} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Grand-père")}</text>
              <text x={gpmX+54} y={80} fontSize={11} fill="#555">{gpm?.isDeceased ? '† ' : ''}{prenomConnu(gpm?.prenom)}</text>
              <text x={gpmX+54} y={94} fontSize={10} fill={couleurNumero(gpm, '#A0522D')} fontWeight="bold">{numeroAffiche(gpm)}</text>
              <line x1={gpmX+NW} y1={75} x2={gmmX} y2={75} stroke="#1a8f1a" strokeWidth={2}/>

              {renderNodeShape((gmm?.genre) || 'FEMME', gmmX, 40, NW, NH, '#A0522D', 3, 'white', () => setSelectedMember(gmm || null))}
              <circle cx={gmmX+26} cy={75} r={20} fill="#A0522D" opacity="0.25"/>
              {photoSure(gmm?.photo) && <image href={photoSure(gmm?.photo)} x={gmmX+6} y={55} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-gmm)"/>}
              <defs><clipPath id="c-gmm"><circle cx={gmmX+26} cy={75} r={20}/></clipPath></defs>
              <text x={gmmX+54} y={66} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Grand-mère")}</text>
              <text x={gmmX+54} y={80} fontSize={11} fill="#555">{gmm?.isDeceased ? '† ' : ''}{prenomConnu(gmm?.prenom)}</text>
              <text x={gmmX+54} y={94} fontSize={10} fill={couleurNumero(gmm, '#A0522D')} fontWeight="bold">{numeroAffiche(gmm)}</text>
              {/* Verticale couple maternel → mère G0 : au centre du gap entre gpm et gmm */}
              <line x1={mMidX} y1={75} x2={mMidX} y2={190} stroke="#1a8f1a" strokeWidth={2}/>

              {/* « + » sur une case de grand-parent encore vide : on l'ajoute soi-même,
                  il / elle confirme (un défunt se déclare par « Ajouter un défunt ») */}
              {!estRempli(gpp) && renderPlusButton(gppX+80, 65, 'Ajouter grand-père (côté père)', 'grand-pere', 'pere')}
              {!estRempli(gmp) && renderPlusButton(gmpX+80, 65, 'Ajouter grand-mère (côté père)', 'grand-mere', 'pere')}
              {!estRempli(gpm) && renderPlusButton(gpmX+80, 65, 'Ajouter grand-père (côté mère)', 'grand-pere', 'mere')}
              {!estRempli(gmm) && renderPlusButton(gmmX+80, 65, 'Ajouter grand-mère (côté mère)', 'grand-mere', 'mere')}
            </g>
          )}

          {/* ── G0 : Parents ── */}
          <g className="generation-g0">
            {renderNodeShape((pereMember?.genre) || 'HOMME', pX, 190, NW, NH, '#CD853F', 3, 'white', () => setSelectedMember(pereMember||null))}
            <circle cx={pX+26} cy={225} r={20} fill="#CD853F" opacity="0.25"/>
            {photoSure(pereMember?.photo) && <image href={photoSure(pereMember?.photo)} x={pX+6} y={205} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-pere)"/>}
            <defs><clipPath id="c-pere"><circle cx={pX+26} cy={225} r={20}/></clipPath></defs>
            <text x={pX+54} y={216} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Mari / Père")}</text>
            <text x={pX+54} y={230} fontSize={11} fill="#555">{pereMember?.isDeceased ? '† ' : ''}{prenomConnu(pereMember?.prenom||userData.prenomPere)}</text>
            <text x={pX+54} y={244} fontSize={10} fill={couleurNumero(pereMember, '#CD853F')} fontWeight="bold">{numeroAffiche(pereMember || { numeroH: userData.numeroHPere })}</text>

            <line x1={pX+NW} y1={225} x2={mX} y2={225} stroke="#1a8f1a" strokeWidth={2}/>
            <text x={pmMidX} y={217} textAnchor="middle" fontSize={11} fill="#FF9800" fontWeight="bold">{tr("Conjoints")}</text>

            {renderNodeShape((mereMember?.genre) || 'FEMME', mX, 190, NW, NH, '#CD853F', 3, 'white', () => setSelectedMember(mereMember||null))}
            <circle cx={mX+26} cy={225} r={20} fill="#CD853F" opacity="0.25"/>
            {photoSure(mereMember?.photo) && <image href={photoSure(mereMember?.photo)} x={mX+6} y={205} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-mere)"/>}
            <defs><clipPath id="c-mere"><circle cx={mX+26} cy={225} r={20}/></clipPath></defs>
            <text x={mX+54} y={216} fontSize={11} fontWeight="bold" fill="#2c5530">{tr("Femme / Mère")}</text>
            <text x={mX+54} y={230} fontSize={11} fill="#555">{mereMember?.isDeceased ? '† ' : ''}{prenomConnu(mereMember?.prenom||userData.prenomMere)}</text>
            <text x={mX+54} y={244} fontSize={10} fill={couleurNumero(mereMember, '#CD853F')} fontWeight="bold">{numeroAffiche(mereMember || { numeroH: userData.numeroHMere })}</text>

            {/* Part exactement de la ligne "Conjoints" (y=225, entre père et mère) — avant,
                cette verticale démarrait à y=260 (bas des cartes), laissant un vide visible
                de 35px entre la ligne des conjoints et la descente vers les enfants. */}
            <line x1={pmMidX} y1={225} x2={pmMidX} y2={310} stroke="#1a8f1a" strokeWidth={2}/>
            {/* « + » seulement sur une case encore vide : un père / une mère déjà confirmé(e) ne se relie pas deux fois */}
            {!estRempli(pereMember) && renderPlusButton(pX+80, 215, 'Lier père', 'pere')}
            {!estRempli(mereMember) && renderPlusButton(mX+80, 215, 'Lier mère', 'mere')}
            {/* Mère confirmée : on ouvre l'arbre de sa famille (l'enfant en est membre).
                Arbre complet seulement : l'accueil reste simple */}
            {!reduit && mereMember?.id.startsWith('real-') && !mereMember.isDeceased && (
              <g style={{cursor:'pointer'}} onClick={()=>handleViewArbreParent(mereMember.numeroH, mereMember.prenom)}>
                <rect x={mX+2} y={265} width={72} height={16} rx={6} fill="#CD853F" opacity="0.9"/>
                <text x={mX+38} y={276} fontSize={9} textAnchor="middle" fill="white" fontWeight="bold">{tr("Voir arbre")}</text>
              </g>
            )}
          </g>

          {/* Barre horizontale G1 couvrant tous les nœuds */}
          <line x1={g1BarL} y1={310} x2={g1BarR} y2={310} stroke="#1a8f1a" strokeWidth={2}/>
          {/* Branches descendantes vers chaque nœud G1 */}
          {g1Xs.slice(demiPere.length, vousG1Idx + 1).map((x, i) => <line key={`b1-${i}`} x1={x+NW/2} y1={310} x2={x+NW/2} y2={350} stroke="#1a8f1a" strokeWidth={2}/>)}
          {/* Demi-frères / sœurs par le père : une ligne du père seul */}
          {demiPere.length > 0 && (() => {
            const xs = demiPere.map((_, i) => g1Xs[i] + NW / 2)
            const depart = pX + 20
            return (
              <g>
                <line x1={depart} y1={260} x2={depart} y2={292} stroke="#1a8f1a" strokeWidth={2}/>
                <line x1={Math.min(depart, ...xs)} y1={292} x2={Math.max(depart, ...xs)} y2={292} stroke="#1a8f1a" strokeWidth={2}/>
                {xs.map((x, i) => <line key={`dp-${i}`} x1={x} y1={292} x2={x} y2={350} stroke="#1a8f1a" strokeWidth={2}/>)}
              </g>
            )
          })()}
          {/* Demi-frères / sœurs par la mère : une ligne de la mère seule */}
          {demiMere.length > 0 && (() => {
            const xs = demiMere.map((_, i) => g1Xs[demiMereIdx0 + i] + NW / 2)
            const depart = mX + NW - 20
            return (
              <g>
                <line x1={depart} y1={260} x2={depart} y2={292} stroke="#1a8f1a" strokeWidth={2}/>
                <line x1={Math.min(depart, ...xs)} y1={292} x2={Math.max(depart, ...xs)} y2={292} stroke="#1a8f1a" strokeWidth={2}/>
                {xs.map((x, i) => <line key={`dm-${i}`} x1={x} y1={292} x2={x} y2={350} stroke="#1a8f1a" strokeWidth={2}/>)}
              </g>
            )
          })()}

          {/* ── G1 : Fratrie DYNAMIQUE + VOUS + Conjoint ── */}
          <g className="generation-g1">
            {/* Frères et sœurs (tous, dynamiquement) */}
            {[...fratrieGauche, ...demiMere].map((sib, i) => {
                  const x = i < fratrieGauche.length ? g1Xs[i] : g1Xs[demiMereIdx0 + i - fratrieGauche.length]
                  const clipId = `c-sib-${i}`
                  const demi = coteDemi(sib)
                  return (
                    <g key={sib.id}>
                      {renderSVGNode(sib.genre, x, 350, sib.prenom, sib.numeroH,
                        (sib.relation === 'frere' ? (demi ? 'Demi-frère' : 'Frère') : (demi ? 'Demi-sœur' : 'Sœur')) + (demi === 'pere' ? ' (père)' : demi === 'mere' ? ' (mère)' : ''),
                        sib.photo, sib.dateNaissance, sib.dateDeces, clipId,
                        () => setSelectedMember(sib))}
                      {!reduit && renderCaseConjoint(sib.numeroH, x, 423)}
                    </g>
                  )
                })}
            {/* Cases vides. Utile surtout si le parent commun est décédé : sinon, partagez un
                parent confirmé et le frère/la sœur apparaît automatiquement. */}
            {fratrieVide.map((r, i) => {
              const x = g1Xs[fratrieGauche.length + i]
              const nom = r === 'frere' ? 'Frère' : 'Sœur'
              return (
                <g key={`vide-${r}`}>
                  {renderSVGNode(r === 'frere' ? 'HOMME' : 'FEMME', x, 350, ' ', '', nom, undefined, undefined, undefined, `c-ph-${r}`, undefined)}
                  {renderPlusButton(x+80, 375, tr(trHors("Lier {a}", { a: nom.toLowerCase() })), r)}
                </g>
              )
            })}

            {/* VOUS */}
            {renderNodeShape(
              (userData.genre?.toUpperCase() || 'HOMME') as 'HOMME'|'FEMME'|'AUTRE',
              vousX, 350, NW, NH, '#667eea', 4, 'white',
              () => setSelectedMember(familyMembers.find(m=>m.numeroH===userData.numeroH)||null),
              { className: 'current-user' }
            )}
            <circle cx={vousX+26} cy={385} r={20} fill="#667eea" opacity="0.4"/>
            {userData.photo && <image href={photoSure(userData.photo)} x={vousX+6} y={365} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-vous)"/>}
            <defs><clipPath id="c-vous"><circle cx={vousX+26} cy={385} r={20}/></clipPath></defs>
            <text x={vousX+54} y={377} fontSize={11} fontWeight="bold" fill="#667eea">{tr("VOUS")}</text>
            <text x={vousX+54} y={391} fontSize={11} fill="#555">{userData.prenom}</text>
            <text x={vousX+54} y={405} fontSize={10} fill="#667eea" fontWeight="bold">{numeroAffiche(userData)}</text>
            <circle cx={vousX+NW-8} cy={358} r={5} fill="#FF9800"/>
            {/* Pas de « + » sur une case occupée : un enfant s'ajoute sur une case vide
                ou par « + Ajouter » dans l'arbre complet */}

            {/* Conjoint */}
            {hasConjoint && (
              <>
                {plusieursEpouses ? (
                  <>
                    <line x1={departEpousesX} y1={350} x2={departEpousesX} y2={barreEpousesY} stroke="#1a8f1a" strokeWidth={2}/>
                    <line x1={departEpousesX} y1={barreEpousesY} x2={(g1Xs[vousG1Idx + 1 + autresConjoints.length] ?? conjX) + NW / 2} y2={barreEpousesY} stroke="#1a8f1a" strokeWidth={2}/>
                    <line x1={conjMidX} y1={barreEpousesY} x2={conjMidX} y2={350} stroke={exConjoint ? '#9ca3af' : '#1a8f1a'} strokeWidth={2} strokeDasharray={exConjoint ? '4 3' : undefined}/>
                    <text x={conjMidX + 10} y={346} textAnchor="middle" fontSize={10} fill={exConjoint ? '#9ca3af' : '#FF9800'} fontWeight="bold">{exConjoint ? '💔' : '♥'}</text>
                  </>
                ) : (
                  <>
                    <line x1={vousX+NW} y1={385} x2={conjX} y2={385} stroke="#1a8f1a" strokeWidth={2}/>
                    <text x={Math.round((vousX+NW+conjX)/2)} y={377} textAnchor="middle" fontSize={10} fill="#FF9800" fontWeight="bold">♥</text>
                  </>
                )}
                {renderNodeShape(
                  (conjointAffiche?.genre?.toUpperCase()==='FEMME' ? 'FEMME' : 'HOMME') as 'HOMME'|'FEMME'|'AUTRE',
                  conjX, 350, NW, NH, '#667eea', 3, 'white',
                  () => setSelectedMember(familyMembers.find(m=>m.relation==='conjoint')||null)
                )}
                <circle cx={conjX+26} cy={385} r={20} fill="#667eea" opacity="0.25"/>
                {photoSure(conjointAffiche?.photo) && <image href={photoSure(conjointAffiche?.photo)} x={conjX+6} y={365} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath="url(#c-conj)"/>}
                <defs><clipPath id="c-conj"><circle cx={conjX+26} cy={385} r={20}/></clipPath></defs>
                <text x={conjX+54} y={377} fontSize={11} fontWeight="bold" fill="#2c5530">
                  {conjointAffiche?.genre?.toUpperCase()==='HOMME' ? tr("Époux") : tr("Épouse")}{autresConjoints.length > 0 ? ' 1' : ''}
                  {!realConjoint && (exConjoint ? tr(" (séparés)") : tr(" (non confirmé)"))}
                </text>
                <text x={conjX+54} y={391} fontSize={11} fill="#555">{conjointAffiche?.prenom}</text>
                <text x={conjX+54} y={405} fontSize={10} fill="#667eea" fontWeight="bold">{numeroAffiche(conjointAffiche)}</text>
                {/* La famille du conjoint ne s'ouvre qu'avec un lien confirmé (chaque famille reste à part) — arbre complet seulement */}
                {!reduit && realConjoint && (
                  <g style={{cursor:'pointer'}} onClick={()=>handleViewSpouseTree(conjointAffiche?.numeroH || '')}>
                    <rect x={conjX+2} y={425} width={72} height={16} rx={6} fill="#667eea" opacity="0.85"/>
                    <text x={conjX+38} y={436} fontSize={9} textAnchor="middle" fill="white" fontWeight="bold">{tr("Voir arbre")}</text>
                  </g>
                )}
                {!realConjoint && !exConjoint && renderPlusButton(conjX+80, 375, 'Lier conjoint(e)', 'conjoint')}
                {/* Autres épouses (actives, ou séparées encore affichées) */}
                {autresConjoints.map((c, k) => {
                  const x = g1Xs[vousG1Idx + 2 + k]
                  if (x === undefined) return null
                  // Descente droite depuis la barre du mari jusqu'à cette épouse
                  const separe = c.statut === 'separe'
                  const clip = `c-conj-${k}`
                  return (
                    <g key={c.numeroH}>
                      <line x1={x + NW / 2} y1={barreEpousesY} x2={x + NW / 2} y2={350} stroke={separe ? '#9ca3af' : '#1a8f1a'} strokeWidth={2} strokeDasharray={separe ? '4 3' : undefined}/>
                      <text x={x + NW / 2 + 10} y={346} textAnchor="middle" fontSize={10} fill={separe ? '#9ca3af' : '#FF9800'} fontWeight="bold">{separe ? '💔' : '♥'}</text>
                      {renderNodeShape((c.genre?.toUpperCase()==='HOMME' ? 'HOMME' : 'FEMME') as 'HOMME'|'FEMME'|'AUTRE', x, 350, NW, NH, separe ? '#9ca3af' : '#667eea', 3, 'white',
                        () => setSelectedMember({ id: `conj-${c.numeroH}`, numeroH: c.numeroH, prenom: c.prenom || '', nomFamille: c.nomFamille || '',
                          genre: (c.genre?.toUpperCase()==='HOMME' ? 'HOMME' : 'FEMME'), photo: c.photo, relation: 'conjoint', generation: 'G1', isVisible: true }))}
                      <circle cx={x+26} cy={385} r={20} fill="#667eea" opacity="0.25"/>
                      {photoSure(c.photo) && <image href={photoSure(c.photo)} x={x+6} y={365} width={40} height={40} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`}/>}
                      <defs><clipPath id={clip}><circle cx={x+26} cy={385} r={20}/></clipPath></defs>
                      <text x={x+54} y={377} fontSize={11} fontWeight="bold" fill="#2c5530">
                        {c.genre?.toUpperCase()==='HOMME' ? tr("Époux") : tr("Épouse")} {k + 2}{separe ? tr(" (séparés)") : ''}
                      </text>
                      <text x={x+54} y={391} fontSize={11} fill="#555">{c.prenom}</text>
                      <text x={x+54} y={405} fontSize={10} fill="#667eea" fontWeight="bold">{numeroAffiche(c)}</text>
                      {!separe && (
                        <g style={{cursor:'pointer'}} onClick={()=>handleViewSpouseTree(c.numeroH)}>
                          <rect x={x+2} y={425} width={72} height={16} rx={6} fill="#667eea" opacity="0.85"/>
                          <text x={x+38} y={436} fontSize={9} textAnchor="middle" fill="white" fontWeight="bold">{tr("Voir arbre")}</text>
                        </g>
                      )}
                    </g>
                  )
                })}
              </>
            )}

            {/* Vertical vers G2 — part de la ligne "♥" du couple (y=385) quand il y a un
                conjoint, comme pour Conjoints en G0, au lieu du bas des cartes (y=420) qui
                laissait le même vide visible de 35px. Sans conjoint, downX tombe déjà au
                centre de VOUS : pas besoin de remonter, y=420 reste correct. */}
            {g2Slots > 0 && !groupesMeres.length && <line x1={downX} y1={hasConjoint && !plusieursEpouses ? 385 : 420} x2={downX} y2={460} stroke="#1a8f1a" strokeWidth={2}/>}
          </g>

          {/* ── Barre G1→G2 : étendue pour toujours inclure downX ── */}
          {g2Slots > 0 && !groupesMeres.length && <line x1={g2BarL} y1={460} x2={g2BarR} y2={460} stroke="#1a8f1a" strokeWidth={2}/>}
          {/* Branches descendantes vers chaque nœud G2 */}
          {g2Xs.map((x, i) => <line key={`b2-${i}`} x1={x+NW/2} y1={460} x2={x+NW/2} y2={490} stroke="#1a8f1a" strokeWidth={2}/>)}
          {/* Enfants d'une autre épouse : ils descendent de leur mère */}
          {groupesMeres.map(g => {
            const gauche = Math.min(g.departX, g2Xs[g.debut] + NW / 2)
            const droite = Math.max(g.departX, g2Xs[g.fin] + NW / 2)
            return (
              <g key={`mere-${g.j}`}>
                <line x1={g.departX} y1={g.departY} x2={g.departX} y2={460} stroke="#1a8f1a" strokeWidth={2}/>
                <line x1={gauche} y1={460} x2={droite} y2={460} stroke="#1a8f1a" strokeWidth={2}/>
              </g>
            )
          })}

          {/* ── G2 : Enfants DYNAMIQUES ── */}
          <g className="generation-g2">
            {g2Members.length > 0
              ? g2Members.map((child, i) => {
                  const x = g2Xs[i]
                  const clipId = `c-child-${i}`
                  const label = child.genre === 'FEMME' ? 'Fille' : 'Garçon'
                  return (
                    <g key={child.id}>
                      {renderSVGNode(
                        child.genre, x, 490,
                        child.prenom || '—', child.numeroH || '',
                        label, child.photo, child.dateNaissance, child.dateDeces,
                        clipId, () => setSelectedMember(child)
                      )}
                      {!reduit && renderCaseConjoint(child.numeroH, x, 563)}
                    </g>
                  )
                })
              : g2Vides === 1 ? (
                <>
                  {renderPersonNode({genre:'HOMME', prenom:'', nomFamille:'', numeroH:''}, g2Xs[0], 490, NW, NH, {label:'Enfant'})}
                  {renderPlusButton(g2Xs[0]+80, 515, 'Ajouter un enfant', 'enfant')}
                </>
              ) : g2Vides === 2 && (
                <>
                  {renderPersonNode({genre:'FEMME', prenom:'', nomFamille:'', numeroH:''}, g2Xs[0], 490, NW, NH, {label:'Fille'})}
                  {renderPersonNode({genre:'HOMME', prenom:'', nomFamille:'', numeroH:''}, g2Xs[1], 490, NW, NH, {label:'Garçon'})}
                  {renderPlusButton(g2Xs[0]+80, 515, 'Ajouter fille', 'enfant')}
                  {renderPlusButton(g2Xs[1]+80, 515, 'Ajouter garçon', 'enfant')}
                </>
              )
            }
          </g>

          {/* ── G3 : Petits-enfants réels — un groupe par vrai parent, HOMME=rectangle / FEMME=hexagone ── */}
          {g3Groups.map((group, gi) => {
            const G3_Y = 610
            // Une barre par famille, à deux hauteurs en alternance : deux familles
            // voisines ne se confondent jamais en une seule barre
            const BAR_Y = gi % 2 === 0 ? 600 : 582
            const barL = Math.min(...group.xs.map(x => x + NW / 2), group.parentCenterX)
            const barR = Math.max(...group.xs.map(x => x + NW / 2), group.parentCenterX)
            return (
              <g key={`g3-group-${group.parentNumeroH}`}>
                {/* Verticale : du vrai parent G2 → barre G3 */}
                <line x1={group.parentCenterX} y1={560} x2={group.parentCenterX} y2={BAR_Y} stroke="#1a8f1a" strokeWidth={2}/>
                {/* Barre horizontale de ce groupe */}
                <line x1={barL} y1={BAR_Y} x2={barR} y2={BAR_Y} stroke="#1a8f1a" strokeWidth={2}/>
                {/* Branches descendantes vers chaque petit-enfant de ce parent */}
                {group.xs.map((x, i) => (
                  <line key={`b3-${group.parentNumeroH}-${i}`} x1={x + NW / 2} y1={BAR_Y} x2={x + NW / 2} y2={G3_Y} stroke="#1a8f1a" strokeWidth={2}/>
                ))}
                <g className="generation-g3">
                  {group.children.map((gc, i) => (
                    <g key={gc.id}>
                      {renderSVGNode(
                        gc.genre,         // HOMME → rect, FEMME → hexagone ← règle respectée
                        group.xs[i], G3_Y,
                        gc.prenom || '—', gc.numeroH || '',
                        gc.genre === 'FEMME' ? 'Petite-fille' : 'Petit-fils',
                        gc.photo, gc.dateNaissance, undefined,
                        `c-gc-${group.parentNumeroH}-${i}`,
                        () => setSelectedMember(gc)
                      )}
                    </g>
                  ))}
                </g>
              </g>
            )
          })}

         </g>
        </svg>
        )
       })()}
      </div>

      {/* Famille élargie : oncles, tantes, cousins, neveux, nièces confirmés (pas de place
          dans le dessin, qui garde les lignes directes). Jamais une autre famille. */}
      {!reduit && (() => {
        // Liens confirmés ET défunts déclarés comme oncle, tante, cousin(e)
        const ORDRE = ['oncle', 'tante', 'cousin', 'cousine', 'neveu', 'niece']
        // Oncles et tantes dont le côté est connu : déjà dans leur case du dessin
        const dansUneCase = (relation: string, cote?: string | null) =>
          (relation === 'oncle' || relation === 'tante') && (cote === 'pere' || cote === 'mere')
        const elargie = visibleMembers.filter(m => (m.id.startsWith('real-') || m.isDeceased) && ORDRE.includes(m.relation) && !dansUneCase(m.relation, m.branche))
          .sort((a, b) => ORDRE.indexOf(a.relation) - ORDRE.indexOf(b.relation))
        const vus = new Set(elargie.map(m => m.numeroH))
        const nev = neveux.filter(n => !treeHidden.includes(n.numeroH) && !vus.has(n.numeroH) && !!vus.add(n.numeroH))
        const decl = liensDeclares.filter(l => !dansUneCase(l.relation, l.cote) && !treeHidden.includes(l.personne.numeroH) && !vus.has(l.personne.numeroH) && !!vus.add(l.personne.numeroH))
        if (elargie.length === 0 && nev.length === 0 && decl.length === 0) return null
        const LIBELLE_DECL: Record<string, string> = {
          'grand-pere': 'Grand-père', 'grand-mere': 'Grand-mère', oncle: 'Oncle', tante: 'Tante', cousin: 'Cousin', cousine: 'Cousine',
          neveu: 'Neveu', niece: 'Nièce', 'petit-fils': 'Petit-fils', 'petite-fille': 'Petite-fille'
        }
        const libelle = (r: string, b?: string) => {
          const base = r === 'oncle' ? 'Oncle' : r === 'tante' ? 'Tante' : r === 'cousin' ? 'Cousin' : r === 'neveu' ? 'Neveu' : r === 'niece' ? 'Nièce' : 'Cousine'
          return b === 'paternel' || b === 'pere' ? `${tr(base)} (${tr("côté père")})` : b === 'maternel' || b === 'mere' ? `${tr(base)} (${tr("côté mère")})` : tr(base)
        }
        // Chaque personne s'ouvre comme dans l'arbre (fiche, masquer de mon arbre…)
        const puce = (cle: string, titre: string, nom: string, decede?: boolean, membre?: FamilyMember) => (
          <li key={cle}>
            <button type="button" onClick={() => membre && setSelectedMember(membre)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-800 text-sm hover:bg-emerald-100 dark:hover:bg-emerald-900/40">
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">{titre}</span>
              <span className="text-gray-700 dark:text-gray-200">{decede ? '† ' : ''}{nom}</span>
            </button>
          </li>
        )
        const RELATION_FICHE: Record<string, FamilyMember['relation']> = {
          'grand-pere': 'grand-pere', 'grand-mere': 'grand-mere', oncle: 'oncle', tante: 'tante', cousin: 'cousin', cousine: 'cousine',
          neveu: 'neveu', niece: 'niece', 'petit-fils': 'enfant', 'petite-fille': 'enfant'
        }
        const FEMININ = new Set(['grand-mere', 'tante', 'cousine', 'niece', 'petite-fille'])
        const fiche = (id: string, p: PersonneLiee, relation: string): FamilyMember => ({
          id, numeroH: p.numeroH, prenom: p.prenom || '', nomFamille: p.nomFamille || '',
          genre: (p.genre as FamilyMember['genre']) || (FEMININ.has(relation) ? 'FEMME' : 'HOMME'),
          dateNaissance: p.dateNaissance, dateDeces: p.dateDeces || undefined, photo: p.photo,
          relation: RELATION_FICHE[relation] || 'cousin', generation: '', isDeceased: !!(p.decede || p.dateDeces), isVisible: true
        })
        return (
          <div className="arbre-controls mt-4 p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg border border-emerald-200 dark:border-emerald-800">
            <h4 className="text-sm font-semibold text-emerald-900 dark:text-emerald-200 mb-2">{tr("🌳 Famille élargie")}</h4>
            <ul className="flex flex-wrap gap-2">
              {elargie.map(m => puce(m.id, libelle(m.relation, m.branche), `${m.prenom || ''} ${m.nomFamille || ''}`.trim(), m.isDeceased, m))}
              {decl.map(l => puce(`decl-${l.id}`, tr(LIBELLE_DECL[l.relation] || l.relation) + (l.cote ? ` (${l.cote === 'pere' ? tr("côté père") : tr("côté mère")})` : ''),
                `${l.personne.prenom || ''} ${l.personne.nomFamille || ''}`.trim(), !!l.personne.decede, fiche(`decl-${l.id}`, l.personne, l.relation)))}
              {nev.map(n => puce(`nev-${n.numeroH}`, n.genre === 'FEMME' ? tr('Nièce') : tr('Neveu'), `${n.prenom || ''} ${n.nomFamille || ''}`.trim() + (n.parentPrenom ? ` (${tr("enfant de {nom}", { nom: n.parentPrenom })})` : ''), !!(n.decede || n.dateDeces),
                fiche(`nev-${n.numeroH}`, n, n.genre === 'FEMME' ? 'niece' : 'neveu')))}
            </ul>
          </div>
        )
      })()}

      {/* Personnes masquées : liste avec bouton Réafficher */}
      {treeHidden.length > 0 && onTreeHiddenChange && (
        <div className="arbre-controls mt-4 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-800">
          <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200 mb-2">{tr("👁️ Personnes masquées dans mon arbre")}</h4>
          <p className="text-xs text-amber-800 dark:text-amber-300 mb-2">{tr("Vous ne les voyez plus dans l'arbre. Cliquez sur « Réafficher » pour les faire réapparaître.")}</p>
          <ul className="space-y-1">
            {treeHidden.map((numeroH) => (
              <li key={numeroH} className="flex items-center justify-between gap-2 text-sm">
                {/* Nom + NuméroH sans son compteur confidentiel (réservé à la page Identité) */}
                <span className="text-gray-700 dark:text-gray-300">
                  {nomMasque(numeroH) && <strong className="mr-2">{nomMasque(numeroH)}</strong>}
                  <span className="font-mono">{getNumeroHForDisplay(numeroH, false)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const newList = treeHidden.filter((n) => n !== numeroH);
                    onTreeHiddenChange(newList);
                  }}
                  className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium"
                >
                  {tr("Réafficher")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Détails du membre sélectionné — autres membres : nom, NumeroH et photo uniquement */}
      {selectedMember && (() => {
        const isCurrentUser = userData?.numeroH && String(selectedMember.numeroH).trim() === String(userData.numeroH).trim();
        const canHide = !isCurrentUser && onTreeHiddenChange && selectedMember.numeroH && selectedMember.numeroH !== 'N/A';
        return (
          <div className="member-details-modal">
            <div className="modal-content">
              <div className="modal-header">
                <h3>{tr("Détails de")}{" "}{selectedMember.prenom} {selectedMember.nomFamille}</h3>
                <button onClick={() => setSelectedMember(null)}>✕</button>
              </div>
              
              <div className="modal-body">
                <div className="detail-photo">
                  {selectedMember.photo ? (
                    <img src={selectedMember.photo} alt={selectedMember.prenom} />
                  ) : (
                    <div className="avatar-large">
                      {selectedMember.prenom.charAt(0)}
                    </div>
                  )}
                </div>
                
                <div className="detail-info">
                  {!isCurrentUser && !selectedMember.isDeceased && selectedMember.numeroH && selectedMember.numeroH !== 'N/A' && !selectedMember.numeroH.startsWith('ENF-') && (
                    <button
                      type="button"
                      onClick={() => { ecrireA({ numeroH: selectedMember.numeroH, nom: `${selectedMember.prenom} ${selectedMember.nomFamille}`.trim() }); setSelectedMember(null); }}
                      className="mb-3 w-full text-sm px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                    >
                      {tr("💬 Écrire")}
                    </button>
                  )}
                  {onSignalerDeces && !isCurrentUser && !selectedMember.isDeceased && selectedMember.numeroH && selectedMember.numeroH !== 'N/A' && (
                    <button
                      type="button"
                      onClick={() => { onSignalerDeces({ numeroH: selectedMember.numeroH, prenom: selectedMember.prenom, nomFamille: selectedMember.nomFamille }); setSelectedMember(null); }}
                      className="mb-3 w-full text-sm px-3 py-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-red-50 hover:border-red-300 hover:text-red-600 transition-colors"
                    >
                      {tr("🕯️ Signaler décès")}
                    </button>
                  )}
                  {canHide && (
                    <div className="mb-4 p-3 bg-slate-100 dark:bg-slate-700/50 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          const num = String(selectedMember.numeroH).trim();
                          if (!treeHidden.includes(num)) {
                            onTreeHiddenChange([...treeHidden, num]);
                            setSelectedMember(null);
                          }
                        }}
                        className="px-3 py-2 rounded-lg font-medium text-sm bg-amber-600 hover:bg-amber-700 text-white"
                      >
                        {tr("🙈 Masquer cette personne de mon arbre")}
                      </button>
                      <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">
                        {tr("Elle ne sera plus visible dans votre arbre. Vous pourrez la réafficher plus tard via la liste « Personnes masquées ».")}
                      </p>
                    </div>
                  )}
                  <div className="info-grid">
                    <div className="info-item">
                      <span className="label">{tr("NumeroH:")}</span>
                      <span className="value">{getNumeroHForDisplay(selectedMember.numeroH, isCurrentUser)}</span>
                    </div>
                    {isCurrentUser && (
                      <>
                        <div className="info-item">
                          <span className="label">{tr("Genre:")}</span>
                          <span className="value">{tr(selectedMember.genre)}</span>
                        </div>
                        <div className="info-item">
                          <span className="label">{tr("Relation:")}</span>
                          <span className="value">{isCurrentUser ? tr("⭐ Vous") : `${getRelationIcon(selectedMember.relation)} ${tr(NOM_RELATION[selectedMember.relation] || selectedMember.relation)}`}</span>
                        </div>
                        <div className="info-item">
                          <span className="label">{tr("Génération:")}</span>
                          <span className="value">{selectedMember.generation}</span>
                        </div>
                        {selectedMember.dateNaissance && (
                          <div className="info-item">
                            <span className="label">{tr("Date de naissance:")}</span>
                            <span className="value">{new Date(selectedMember.dateNaissance).toLocaleDateString()}</span>
                          </div>
                        )}
                        {selectedMember.dateDeces && (
                          <div className="info-item">
                            <span className="label">{tr("Date de décès:")}</span>
                            <span className="value">{new Date(selectedMember.dateDeces).toLocaleDateString()}</span>
                          </div>
                        )}
                        <div className="info-item">
                          <span className="label">{tr("Statut:")}</span>
                          <span className="value">
                            {selectedMember.isDeceased ? tr("🕊️ Décédé") : tr("❤️ Vivant")}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* ── Documents historiques ── */}
                  {selectedMember.numeroH && selectedMember.numeroH !== 'N/A' && (
                    <div className="mt-4 border-t border-gray-100 pt-4">
                      <div className="flex flex-wrap items-center justify-between mb-2 gap-3">
                        <h4 className="text-sm font-bold text-gray-800">{tr("📄 Documents historiques")}</h4>
                        <button
                          type="button"
                          onClick={() => setShowAddDoc(v => !v)}
                          className="text-xs px-2 py-1 bg-blue-600 text-white rounded-lg font-medium"
                        >
                          {showAddDoc ? tr("Annuler") : tr("+ Ajouter")}
                        </button>
                      </div>

                      {/* Liste des documents */}
                      {(familyDocs[selectedMember.numeroH] || []).length === 0 && !showAddDoc && (
                        <p className="text-xs text-gray-400 italic">{tr("Aucun document. Actes de naissance, de mariage, photos anciennes…")}</p>
                      )}
                      {(familyDocs[selectedMember.numeroH] || []).map((doc, i) => (
                        <div key={doc.id || i} className="flex items-start gap-2 bg-gray-50 rounded-lg px-3 py-2 mb-1 border border-gray-100">
                          <span className="text-base flex-shrink-0">
                            {doc.type === 'naissance' ? '🟢' : doc.type === 'mariage' ? '💍' : doc.type === 'deces' ? '🕯️' : doc.type === 'militaire' ? '🎖️' : doc.type === 'recensement' ? '📋' : doc.type === 'photo' ? '📷' : '📄'}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-800 truncate">{doc.description}</p>
                            {doc.annee && <p className="text-[10px] text-gray-400">{doc.annee}</p>}
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteDocFromMember(selectedMember.numeroH, doc.id)}
                            className="text-gray-300 hover:text-red-500 text-xs flex-shrink-0"
                          >✕</button>
                        </div>
                      ))}

                      {/* Formulaire d'ajout */}
                      {showAddDoc && (
                        <div className="space-y-2 mt-2 bg-blue-50 rounded-xl p-3 border border-blue-100">
                          <select
                            value={newDoc.type}
                            onChange={e => setNewDoc(v => ({ ...v, type: e.target.value }))}
                            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:border-blue-400"
                          >
                            <option value="naissance">{tr("🟢 Acte de naissance")}</option>
                            <option value="mariage">{tr("💍 Acte de mariage")}</option>
                            <option value="deces">{tr("🕯️ Acte de décès")}</option>
                            <option value="militaire">{tr("🎖️ Dossier militaire")}</option>
                            <option value="recensement">{tr("📋 Recensement")}</option>
                            <option value="photo">{tr("📷 Photo ancienne")}</option>
                            <option value="autre">{tr("📄 Autre document")}</option>
                          </select>
                          <input
                            type="text"
                            value={newDoc.description}
                            onChange={e => setNewDoc(v => ({ ...v, description: e.target.value }))}
                            placeholder={tr("Description (ex: Archives de Conakry, 1952)")}
                            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:border-blue-400"
                          />
                          <input
                            type="text"
                            value={newDoc.annee}
                            onChange={e => setNewDoc(v => ({ ...v, annee: e.target.value }))}
                            placeholder={tr("Année (optionnel)")}
                            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:border-blue-400"
                          />
                          <button
                            type="button"
                            onClick={() => addDocToMember(selectedMember.numeroH)}
                            disabled={!newDoc.description.trim()}
                            className="w-full py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold disabled:opacity-50"
                          >
                            {tr("Enregistrer le document")}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Statistiques + Légende regroupées dans une seule fenêtre modale,
          pour éviter d'avoir un bouton séparé pour chacune. */}
      {showStats && (
        <div className="member-details-modal">
          <div className="modal-content">
            <div className="modal-header">
              <h3>{tr("📊 Aperçu de l'arbre")}</h3>
              <button onClick={() => setShowStats(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="arbre-stats">
                <h4 className="mb-2">{tr("📊 Statistiques")}</h4>
                <div className="stat-card">
                  <p><strong>{tr("Total membres:")}</strong> {visibleMembers.length}</p>
                  <p><strong>{tr("Vivants:")}</strong> {visibleMembers.filter(m => !m.isDeceased).length}</p>
                  <p><strong>{tr("Décédés:")}</strong> {visibleMembers.filter(m => m.isDeceased).length}</p>
                  <p><strong>{tr("Générations:")}</strong> {generations.length}</p>

                  {cercle && (
                    <div className="mt-4 text-left">
                      <h5 className="text-sm sm:text-base font-semibold mb-2">
                        {t('wiz.live.title4')}
                      </h5>
                      <p className="text-xs sm:text-sm text-white/80 mb-3">
                        {tr("Effectifs calculés automatiquement à partir de votre arbre familial.")}
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.brothers_mother')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbFreresMere}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.sisters_mother')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbSoeursMere}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.brothers_father')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbFreresPere}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.sisters_father')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbSoeursPere}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.aunts_maternal')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbTantesMaternelles}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.aunts_paternal')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbTantesPaternelles}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.uncles_maternal')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbOnclesMaternels}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.uncles_paternal')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbOnclesPaternels}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.cousins_male')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbCousins}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.cousins_female')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbCousines}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.daughters')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbFilles}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs font-medium text-white mb-1">
                            {t('label.sons')}
                          </div>
                          <div className="px-3 py-1.5 bg-white/10 rounded-lg text-center font-semibold">
                            {cercle.nbGarcons}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Ancienne vue liste intégrée dans la modale Statistiques */}
                <div className="list-view">
                  <div className="flex items-center justify-between mt-4 mb-2 flex-wrap gap-2">
                    <h4 className="m-0">{tr("📋 Détails des membres")}</h4>
                    <div className="filter-controls">
                      <label>{tr("Génération:")}</label>
                      <select
                        value={generationFilter}
                        onChange={(e) => setGenerationFilter(e.target.value)}
                      >
                        <option value="all">{tr("Toutes")}</option>
                        {generations.map(gen => (
                          <option key={gen} value={gen}>{gen}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="members-list">
                    {filteredMembers.map(member => {
                      const isCurrentUser = userData?.numeroH && String(member.numeroH).trim() === String(userData.numeroH).trim();
                      return (
                        <div 
                          key={member.id}
                          className={`list-member ${member.isDeceased ? 'deceased' : ''}`}
                          onClick={() => setSelectedMember(member)}
                        >
                          <div className="member-avatar">
                            {member.photo ? (
                              <img src={member.photo} alt={member.prenom} />
                            ) : (
                              <div className="avatar-placeholder">
                                {member.prenom.charAt(0)}
                              </div>
                            )}
                          </div>
                          
                          <div className="member-details">
                            <h4>{member.prenom} {member.nomFamille}</h4>
                            <p><strong>{tr("NumeroH:")}</strong> {getNumeroHForDisplay(member.numeroH, isCurrentUser)}</p>
                            {isCurrentUser && (
                              <>
                                <p><strong>{tr("Relation:")}</strong>{" "}{tr("⭐ Vous")}</p>
                                <p><strong>{tr("Génération:")}</strong> G1</p>
                                <p><strong>{tr("Genre:")}</strong> {member.genre}</p>
                                {member.dateNaissance && (
                                  <p><strong>Né:</strong> {new Date(member.dateNaissance).toLocaleDateString()}</p>
                                )}
                                {member.dateDeces && (
                                  <p><strong>{tr("Décédé:")}</strong> {new Date(member.dateDeces).toLocaleDateString()}</p>
                                )}
                              </>
                            )}
                          </div>
                          
                          {isCurrentUser && (
                            <div className="member-status">
                              {member.isDeceased ? (
                                <span className="status deceased">{tr("🕊️ Décédé")}</span>
                              ) : (
                                <span className="status alive">{tr("❤️ Vivant")}</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Mes invitations de famille (statistiques d'invitations) */}
                <div className="mt-6">
                  <h4 className="mb-2 text-base font-semibold text-white">
                    {tr("📩 Mes invitations de famille")}
                  </h4>
                  <div className="bg-white rounded-xl p-3 sm:p-4">
                    <InvitationsReceived userData={userData} />
                  </div>
                </div>

                {/* Légende — regroupée ici avec les statistiques */}
                <div className="mt-6">
                  <h4 className="mb-2">{tr("📘 Légende")}</h4>
                  {recommendations.length > 0 && (
                    <div
                      className="tree-recommendations"
                      style={{
                        marginBottom: '16px',
                        padding: '15px',
                        backgroundColor: '#FEF3C7',
                        border: '2px solid #F59E0B',
                        borderRadius: '8px',
                        textAlign: 'left',
                      }}
                    >
                      <h4 style={{ marginTop: 0, color: '#92400E', fontSize: '14px' }}>
                        {tr("💡 Recommandations pour compléter votre arbre généalogique :")}
                      </h4>
                      <ul style={{ marginBottom: 0, paddingLeft: '20px' }}>
                        {recommendations.map((rec, index) => (
                          <li
                            key={index}
                            style={{ color: '#78350F', marginBottom: '6px', fontSize: '13px' }}
                          >
                            {rec}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="tree-legend-card">
                    <div className="legend-section">
                      <div className="legend-section-title">{tr("Générations :")}</div>
                      <div className="legend-row">
                        <span className="legend-color" style={{ backgroundColor: '#A0522D' }} />
                        <span>{tr("G-1 : Grands-parents")}</span>
                      </div>
                      <div className="legend-row">
                        <span className="legend-color" style={{ backgroundColor: '#CD853F' }} />
                        <span>{tr("G0 : Parents")}</span>
                      </div>
                      <div className="legend-row">
                        <span className="legend-color" style={{ backgroundColor: '#667eea' }} />
                        <span>{tr("G1 : Vous / Fratrie")}</span>
                      </div>
                      <div className="legend-row">
                        <span className="legend-color" style={{ backgroundColor: '#4CAF50' }} />
                        <span>{tr("G2 : Enfants")}</span>
                      </div>
                    </div>
                    <div className="legend-section">
                      <div className="legend-section-title">{tr("Genres :")}</div>
                      <div className="legend-row">
                        <span className="legend-shape legend-male" /> <span>{tr("= Homme")}</span>
                      </div>
                      <div className="legend-row">
                        <span className="legend-shape legend-female" /> <span>{tr("= Femme")}</span>
                      </div>
                      <div className="legend-row">
                        <span className="legend-dot" /> <span>{tr("= Vous")}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL ARBRE DU CONJOINT ══ */}
      {spouseTreeModal.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, maxWidth: 520, width: '95%', maxHeight: '80vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, color: '#2c5530', fontSize: 18 }}>{spouseTreeModal.titre || tr("Arbre familial de {nom}", { nom: realConjoint?.prenom || userData.conjointPrenom || '' })}</h3>
              <button onClick={() => setSpouseTreeModal({ open: false, data: null, loading: false })}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#666' }}>✕</button>
            </div>

            {spouseTreeModal.loading && <p style={{ textAlign: 'center', color: '#888' }}>{tr("Chargement...")}</p>}

            {!spouseTreeModal.loading && spouseTreeModal.data && (
              <>
                {/* Famille de ma mère : j'en fais partie (rien à voir avec un couple) */}
                {!spouseTreeModal.conjoint && (
                  <div style={{ background: '#fdf2e9', border: '1px solid #CD853F', borderRadius: 8, padding: 10, marginBottom: 14, fontSize: 13, color: '#7c3d12' }}>
                    {tr("Voici les membres de l'arbre de sa famille.")}
                    {spouseTreeModal.data.tree?.familyCode && <>{" "}{tr("Code :")}{" "}<strong>{spouseTreeModal.data.tree.familyCode}</strong></>}
                  </div>
                )}
                {spouseTreeModal.conjoint && spouseTreeModal.data.accessLevel === 'visit' && (
                  <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: 8, padding: 10, marginBottom: 14, fontSize: 13, color: '#92400e' }}>
                    {tr("Visite de sa famille : l'arbre, ses membres et sa galerie. Le groupe de messages de sa famille s'ouvre après")}{" "}<strong>{tr("un an de couple")}</strong>{tr(", dans")}{" "}<strong>{spouseTreeModal.data.daysUntilFullAccess}</strong>{" "}{tr("jour(s).")}
                  </div>
                )}
                {spouseTreeModal.conjoint && spouseTreeModal.data.accessLevel === 'full' && (
                  <div style={{ background: '#dcfcdc', border: '1px solid #22a722', borderRadius: 8, padding: 10, marginBottom: 14, fontSize: 13, color: '#0f4b0f' }}>
                    {tr("Union de")}{" "}{spouseTreeModal.data.unionDays}{" "}{tr("jour(s) : vous avez aussi le groupe de messages de sa famille (Messages → famille).")}
                    {spouseTreeModal.data.tree?.familyCode && <>{" "}{tr("Code :")}{" "}<strong>{spouseTreeModal.data.tree.familyCode}</strong></>}
                  </div>
                )}
                {spouseTreeModal.data.tree && (
                  <div>
                    <strong style={{ fontSize: 14, color: '#444' }}>{tr("Membres (")}{spouseTreeModal.data.tree.memberCount || spouseTreeModal.data.tree.members?.length || 0})</strong>
                    <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 }}>
                      {(spouseTreeModal.data.tree.members || []).map((m) => (
                        <div key={m.numeroH} style={{ textAlign: 'center', fontSize: 12 }}>
                          {m.photo
                            ? <img src={photoSure(m.photo)} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', margin: '0 auto', display: 'block', border: '2px solid #d1fae5' }} />
                            : <div style={{ width: 56, height: 56, borderRadius: '50%', margin: '0 auto', background: '#d1fae5', color: '#065f46', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 20 }}>{(m.prenom || '?').charAt(0)}</div>}
                          <div style={{ marginTop: 4, fontWeight: 600, color: '#333' }}>{m.prenom} {m.nomFamille}</div>
                        </div>
                      ))}
                      {(spouseTreeModal.data.tree.deceasedMembers || []).map((d) => (
                        <div key={d.numeroHD} style={{ textAlign: 'center', fontSize: 12 }}>
                          <div style={{ width: 56, height: 56, borderRadius: '50%', margin: '0 auto', background: '#f3f4f6', color: '#6b7280', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 20 }}>†</div>
                          <div style={{ marginTop: 4, fontWeight: 600, color: '#333' }}>{d.prenom} {d.nomFamille}</div>
                          <div style={{ color: '#dc2626', fontWeight: 700 }}>{d.numeroHD}</div>
                        </div>
                      ))}
                    </div>
                    {spouseTreeModal.conjoint && <div style={{ marginTop: 16 }}>
                      {!galerieConjoint.ouverte ? (
                        <button type="button" onClick={() => void ouvrirGalerieConjoint()}
                          style={{ background: '#667eea', color: 'white', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>
                          {tr("🖼️ Voir la galerie de sa famille")}
                        </button>
                      ) : galerieConjoint.chargement ? (
                        <p style={{ color: '#888', fontSize: 13 }}>{tr("Chargement de la galerie…")}</p>
                      ) : galerieConjoint.erreur ? (
                        <p style={{ color: '#e53e3e', fontSize: 13 }}>{galerieConjoint.erreur}</p>
                      ) : galerieConjoint.items.length === 0 ? (
                        <p style={{ color: '#888', fontSize: 13 }}>{tr("Sa famille n'a encore rien partagé dans sa galerie.")}</p>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: 8 }}>
                          {galerieConjoint.items.map((it) => {
                            const url = it.url.startsWith('http') || it.url.startsWith('data:') ? it.url : `${API_BASE}${it.url}`
                            return it.type === 'video'
                              ? <video key={it.id} src={url} controls style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 8 }} />
                              : <img key={it.id} src={url} alt="" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 8 }} />
                          })}
                        </div>
                      )}
                    </div>}
                  </div>
                )}
              </>
            )}

            {!spouseTreeModal.loading && !spouseTreeModal.data && (
              <p style={{ color: spouseTreeModal.refus === 'conjoint' ? '#92400e' : '#e53e3e', textAlign: 'center' }}>
                {spouseTreeModal.refus === 'conjoint'
                  ? `🔒 ${spouseTreeModal.message || tr("Seul son mari ou son épouse peut ouvrir sa famille.")}`
                  : tr("Impossible de charger l'arbre. Réessayez.")}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

