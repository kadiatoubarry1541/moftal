import { trHors, localeDate } from "../../i18n/traduction";
import { useTraduction } from "../../i18n/traduction";
import GalerieAlbum from '../../components/GalerieAlbum'
import OffreGalerie from '../../components/OffreGalerie'
import { avertirOffre, ajouterDureeVideo, type Offre } from '../../utils/offreGaleries'
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import PaymentModal from '../../components/PaymentModal'
import { hideIncrement } from '../../utils/formatNumeroH'
import { ArbreGenealogique } from '../../components/ArbreGenealogique'
import { buildFamilyTree, getCercleDesRacinesCounts } from '../../services/FamilyTreeBuilder'
import { useI18n } from '../../i18n/useI18n'
import type { ArbreConjoint, ChefsArbre, DefuntDetail, DefuntServeur, InfosArbre, PersonneLiee } from '../../types/arbre'
import { marquerVu } from '../../utils/nouveautes'
import { useContenuStable } from '../../utils/useContenuStable'

interface UserData {
  numeroH: string
  prenom: string
  nomFamille: string
  genre: 'HOMME' | 'FEMME' | 'AUTRE'
  photo?: string
  [key: string]: unknown
}

interface PartnerInfo {
  numeroH: string
  prenom: string
  nomFamille: string
  genre?: 'HOMME' | 'FEMME' | 'AUTRE'
  photo?: string
}

interface ParentLinkInfo {
  id: string
  parentNumeroH: string
  childNumeroH: string
  parentType: 'pere' | 'mere'
  parent?: {
    numeroH: string
    prenom: string
    nomFamille: string
    photo?: string
    genre?: 'HOMME' | 'FEMME' | 'AUTRE'
  }
}

interface GalleryItem {
  id: string
  familyName: string
  uploaderNumeroH: string
  uploaderName: string
  album: string
  url: string
  type: 'image' | 'video'
  created_at: string
}

// Durées disponibles : 5 ans = 1 part, 10 ans = 2 parts, 15 ans = 3 parts, 20 ans = 4 parts
const DUREES = [
  { ans: 5,  label: '5 ans',  parts: 1 },
  { ans: 10, label: '10 ans', parts: 2 },
  { ans: 15, label: '15 ans', parts: 3 },
  { ans: 20, label: '20 ans', parts: 4 },
]

function ActivationArbreCard({ treeId, apiBase }: { treeId: string; apiBase: string }) {
  const { tr } = useTraduction()
  const [prixBase, setPrixBase] = useState<number | null>(null);
  const [zone, setZone] = useState('');
  const [dureeIdx, setDureeIdx] = useState(0);
  const [showPaiement, setShowPaiement] = useState(false);
  const [active, setActive] = useState(false);
  const [erreurPrix, setErreurPrix] = useState(false);

  const dureeChoisie = DUREES[dureeIdx];
  const montantTotal = prixBase !== null ? prixBase * dureeChoisie.parts : null;

  useEffect(() => {
    const token = localStorage.getItem('token');
    fetch(`${apiBase}/api/payment/prix-activation`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(r => r.json())
      .then(d => { if (d.success) { setPrixBase(d.prix); setZone(d.label) } else setErreurPrix(true) })
      // Jamais de prix inventé : sans réponse du serveur, on le dit
      .catch(() => setErreurPrix(true));
  }, [apiBase]);

  return (
    <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-4 mb-4">
      <div className="flex items-center gap-3 mb-3">
        <span className="text-3xl">🔒</span>
        <div className="flex-1">
          <p className="font-black text-sm text-amber-900">{tr("Numéro de sang familial — Non activé")}</p>
          <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
            {tr("Votre lignée est enregistrée. Activez votre arbre pour révéler votre")}{" "}<strong>{tr("code de sang unique")}</strong>{" "}{tr("et débloquer toutes les fonctionnalités familiales.")}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <span className="font-black text-2xl tracking-widest" style={{ color: '#fbbf24' }}>F?S?</span>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-amber-200 px-3 py-2 mb-3 text-xs text-amber-800 space-y-1">
        <p>{tr("✅ Code de sang unique de votre lignée, jamais répété")}</p>
        <p>{tr("✅ Accès complet à l'arbre généalogique familial")}</p>
        <p>{tr("✅ Moftal Pay familial activé (caisse commune)")}</p>
        <p>{tr("✅ Désignation des chefs de famille")}</p>
      </div>

      {/* Choix de la durée d'activation */}
      <div className="mb-3">
        <p className="text-xs font-bold text-amber-900 mb-2">{tr("⏳ Choisissez la durée d'activation :")}</p>
        <div className="grid grid-cols-4 gap-1.5">
          {DUREES.map((d, i) => (
            <button
              key={d.ans}
              type="button"
              onClick={() => setDureeIdx(i)}
              className={`rounded-xl py-2 text-xs font-black transition-all border-2 ${
                dureeIdx === i
                  ? 'bg-amber-500 text-white border-amber-500 shadow-md scale-[1.04]'
                  : 'bg-white text-amber-800 border-amber-200 hover:border-amber-400'
              }`}
            >
              {tr(d.label)}
              {prixBase !== null && (
                <span className={`block text-[9px] font-medium mt-0.5 ${dureeIdx === i ? 'text-amber-100' : 'text-amber-500'}`}>
                  {(prixBase * d.parts).toLocaleString()} GNF
                </span>
              )}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-amber-600 mt-1.5 text-center">
          {tr("Renouvelable tous les")}{" "}{dureeChoisie.ans}{" "}{tr("ans ·")}{" "}{prixBase !== null ? trHors("{a} GNF / 5 ans", { a: prixBase.toLocaleString() }) : '…'}
        </p>
      </div>

      {/* Prix total selon zone géographique */}
      {montantTotal !== null && (
        <div className="flex items-center justify-between rounded-xl bg-amber-100 border border-amber-200 px-3 py-2 mb-3">
          <div>
            <p className="text-xs font-bold text-amber-800">{zone} · {dureeChoisie.ans}{" "}{tr("ans")}</p>
            <p className="text-xs text-amber-600">{zone === 'Tarif Afrique' ? tr("🌍 Continent africain") : tr("🌎 Hors Afrique")}</p>
          </div>
          <span className="font-black text-lg text-amber-900">{montantTotal.toLocaleString()} GNF</span>
        </div>
      )}

      {active && (
        <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 mb-2 font-semibold">
          {tr("✅ Arbre activé avec succès ! Rechargez la page pour voir votre code de sang.")}
        </p>
      )}

      <button
        onClick={() => { if (montantTotal) setShowPaiement(true); }}
        disabled={montantTotal === null || active}
        className="w-full py-3 rounded-xl font-black text-sm text-white disabled:opacity-50 transition-all active:scale-95"
        style={{ background: 'linear-gradient(135deg,#f59e0b,#d97706)' }}
      >
        {montantTotal === null
          ? (erreurPrix ? tr("Prix indisponible — vérifiez votre connexion") : tr("Chargement du prix..."))
          : trHors("🩸 Activer mon arbre — {a} ans — {b} GNF", { a: dureeChoisie.ans, b: montantTotal.toLocaleString() })}
      </button>
      <p className="text-xs text-center text-amber-600 mt-1.5">
        Orange Money · MTN MoMo · Visa/Mastercard
      </p>

      {showPaiement && montantTotal && (
        <PaymentModal
          isOpen={showPaiement}
          onClose={() => setShowPaiement(false)}
          onSuccess={() => { setShowPaiement(false); setActive(true); }}
          amount={montantTotal}
          currency="GNF"
          purpose="activation_famille"
          relatedId={treeId}
          description={`Activation arbre familial — ${dureeChoisie.ans} ans`}
        />
      )}
    </div>
  );
}


/** accueil : l'arbre seul, sur la page d'accueil (le reste est dans la page de l'arbre complet). */
export default function Arbre({ accueil = false }: { accueil?: boolean } = {}) {
  const { tr } = useTraduction()
  const [user, setUser] = useState<UserData | null>(null)
  const [partner, setPartner] = useState<PartnerInfo | null>(null)
  const [parentsLinks, setParentsLinks] = useState<ParentLinkInfo[]>([])
  const [activeTab, setActiveTab] = useState<'arbre' | 'arbre-conjoint'>('arbre')
  const { t } = useI18n()

  const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

  // Galerie famille partagée
  const [showGallery, setShowGallery] = useState(false)
  const [sharedItems, setSharedItems] = useState<GalleryItem[]>([])
  const [sharedLoading, setSharedLoading] = useState(false)
  const [activeAlbum, setActiveAlbum] = useState('rencontre')
  const [uploading, setUploading] = useState(false)
  const [galleryView, setGalleryView] = useState<'list' | 'detail'>('list')

  // Personnes masquées dans mon arbre (je ne les vois plus)
  const [treeHidden, setTreeHidden] = useState<string[]>([])

  // Méta de l'arbre (familyCode, bloodNumber — visible admin)
  const [treeInfo, setTreeInfo] = useState<InfosArbre | null>(null)

  // Filtre vivants / décédés / tous
  const [filtreArbre, setFiltreArbre] = useState<'vivants' | 'defunts' | 'tous'>('vivants')

  // Modal signalement de décès
  const [showDecesModal, setShowDecesModal] = useState(false)
  const [memberToReport, setMemberToReport] = useState<PersonneLiee | null>(null)
  const [dateDeces, setDateDeces] = useState('')
  const [anneeDeces, setAnneeDeces] = useState('')
  const [causeDeces, setCauseDeces] = useState('')
  const [submittingDeces, setSubmittingDeces] = useState(false)
  const [msgDeces, setMsgDeces] = useState('')

  // Modal détail défunt
  const [showDefuntDetail, setShowDefuntDetail] = useState(false)
  const [defuntDetail, setDefuntDetail] = useState<DefuntDetail | null>(null)
  const [loadingDefunt, setLoadingDefunt] = useState(false)

  // Désignation des chefs de l'arbre (Gérant 1, Gérant 2, Conseiller)
  const [fund, setFund] = useState<ChefsArbre | null>(null)
  const [showDesignerChefs, setShowDesignerChefs] = useState(false)
  const [newGerant1, setNewGerant1] = useState('')
  const [newGerant2, setNewGerant2] = useState('')
  const [newConseiller, setNewConseiller] = useState('')
  const [savingChefs, setSavingChefs] = useState(false)
  const [msgChefs, setMsgChefs] = useState('')

  const location = useLocation()

  // Onglet ou galerie auto-sélectionné depuis le hub Famille (navigation state)
  useEffect(() => {
    const st = location.state as { openGallery?: boolean } | null
    if (st?.openGallery) setShowGallery(true)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const effectiveUser = useMemo<UserData>(() => user ?? {
    numeroH: '',
    prenom: 'Invité',
    nomFamille: '',
    genre: 'HOMME'
  }, [user])

useEffect(() => {
  const sessionData = JSON.parse(localStorage.getItem('session_user') || '{}')
  const u = sessionData.userData || sessionData
  if (u?.numeroH) setUser(u)
  // Pas de disconnectSocket() : le socket est partagé par toute l'app
  // (cette page n'enregistre aucun écouteur à retirer).
}, [])

useEffect(() => {
  const loadTreeHidden = async () => {
    const token = localStorage.getItem('token')
    if (!token) return
    try {
      const res = await fetch(`${API_BASE}/api/auth/me/tree-hidden`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        if (data.success && Array.isArray(data.treeHidden)) setTreeHidden(data.treeHidden)
      }
    } catch {
      // ignore
    }
  }
  loadTreeHidden()
}, [API_BASE])

useEffect(() => {
  const loadTreeMeta = async () => {
    const token = localStorage.getItem('token')
    if (!token) return
    try {
      const res = await fetch(`${API_BASE}/api/family-tree/tree`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        if (data.success && data.tree) setTreeInfo(data.tree)
      }
    } catch { /* ignore */ }
  }
  loadTreeMeta()
}, [API_BASE])

useEffect(() => {
  const loadPartnerAndParents = async () => {
    try {
      const token = localStorage.getItem('token')
      if (!token) return

      const [partnerRes, parentsRes] = await Promise.all([
        fetch(`${API_BASE}/api/couple/my-partner`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }),
        fetch(`${API_BASE}/api/parent-child/my-parents`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        })
      ])

      // Les deux réponses sont lues avant d'afficher : l'arbre ne se recharge qu'une fois
      const [conjointLu, parentsLus] = await Promise.all([partnerRes, parentsRes].map(r => (r.ok ? r.json() : null)))
      if (conjointLu) {
        const data = conjointLu
        if (data.success && data.partner) {
          setPartner({
            numeroH: data.partner.numeroH,
            prenom: data.partner.prenom,
            nomFamille: data.partner.nomFamille,
            genre: (data.partner.genre || 'AUTRE') as PartnerInfo['genre'],
            photo: data.partner.photo
          })
        } else {
          setPartner(null)
        }
      }

      if (parentsLus) {
        const data = parentsLus
        if (data.success && Array.isArray(data.parents)) {
          setParentsLinks(
            data.parents.map((p: ParentLinkInfo) => ({
              id: p.id,
              parentNumeroH: p.parentNumeroH,
              childNumeroH: p.childNumeroH,
              parentType: p.parentType,
              parent: p.parent
                ? {
                    numeroH: p.parent.numeroH,
                    prenom: p.parent.prenom,
                    nomFamille: p.parent.nomFamille,
                    photo: p.parent.photo,
                    genre: p.parent.genre
                  }
                : undefined
            }))
          )
        } else {
          setParentsLinks([])
        }
      }
    } catch {
      // Erreur réseau : ne pas bloquer l'affichage de l'arbre
    }
  }

  loadPartnerAndParents()
}, [API_BASE])

  // Charger les données du fonds famille (pour afficher/désigner les chefs)
  useEffect(() => {
    const loadFund = async () => {
      const token = localStorage.getItem('token')
      if (!token || !effectiveUser.nomFamille) return
      try {
        const res = await fetch(`${API_BASE}/api/family-fund/mon-compte`, {
          headers: { Authorization: `Bearer ${token}` }
        })
        if (res.ok) {
          const data = await res.json()
          if (data.success && data.existe) setFund(data.compte)
        }
      } catch { /* ignore */ }
    }
    if (effectiveUser.numeroH) loadFund()
  }, [effectiveUser.numeroH, effectiveUser.nomFamille, API_BASE])

const utilisateurComplet: UserData = useMemo(() => {
  let base: UserData = { ...effectiveUser }

  // Conjoint(e) lié(e)
  if (partner) {
    base = {
      ...base,
      conjointPrenom: partner.prenom,
      conjointNumeroH: partner.numeroH,
      conjointNomFamille: partner.nomFamille,
      conjointGenre: partner.genre,
      conjointPhoto: partner.photo
    }
  }

  // Parents liés (via API parent-child/my-parents)
  const pereLink = parentsLinks.find((p) => p.parentType === 'pere' && p.parent)
  const mereLink = parentsLinks.find((p) => p.parentType === 'mere' && p.parent)

  if (pereLink?.parent) {
    base = {
      ...base,
      prenomPere: pereLink.parent.prenom,
      numeroHPere: pereLink.parent.numeroH,
      famillePere: pereLink.parent.nomFamille,
      perePhoto: pereLink.parent.photo
    }
  }

  if (mereLink?.parent) {
    base = {
      ...base,
      prenomMere: mereLink.parent.prenom,
      numeroHMere: mereLink.parent.numeroH,
      familleMere: mereLink.parent.nomFamille,
      merePhoto: mereLink.parent.photo
    }
  }

  return base
}, [effectiveUser, partner, parentsLinks])

  const enhancedUser = useContenuStable(utilisateurComplet)
  const familyMembers = useMemo(() => buildFamilyTree(enhancedUser), [enhancedUser])
  const cercleCounts = useMemo(
    () => getCercleDesRacinesCounts(enhancedUser, familyMembers),
    [enhancedUser, familyMembers]
  )

  // Offre gratuite de la galerie famille : 10 photos + 2 vidéos
  const [offreFamille, setOffreFamille] = useState<Offre | null>(null)
  const loadOffreFamille = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/family/shared-gallery/offre`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      })
      const data = await res.json()
      if (res.ok && data.success) setOffreFamille(data.offre)
    } catch { /* la barre d'offre reste cachée */ }
  }

  const loadSharedGallery = async () => {
    loadOffreFamille()
    try {
      setSharedLoading(true)
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/family/shared-gallery`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        setSharedItems(data.items || [])
      }
    } catch (e) {
      console.error('Erreur chargement galerie partagée:', e)
    } finally {
      setSharedLoading(false)
    }
  }

  const openGallery = () => {
    marquerVu('galerie')
    setShowGallery(true)
    loadSharedGallery()
  }

  const uploadToSharedGallery = async (file: File) => {
    try {
      setUploading(true)
      const token = localStorage.getItem('token')
      const formData = new FormData()
      formData.append('media', file)
      await ajouterDureeVideo(formData, file)
      const res = await fetch(`${API_BASE}/api/family/shared-gallery/${activeAlbum}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      })
      const data = await res.json()
      if (res.ok && data.item) {
        setSharedItems(prev => [data.item, ...prev])
        loadOffreFamille()
        return true
      }
      avertirOffre(data, 'Erreur lors de la publication')
      return false
    } catch {
      alert(tr("Erreur de connexion au serveur"))
      return false
    } finally {
      setUploading(false)
    }
  }

  // Remplacer une de ses photos / vidéos : sa place dans l'offre gratuite est gardée
  const remplacerMediaGalerie = async (id: string, file: File) => {
    try {
      const formData = new FormData()
      formData.append('media', file)
      await ajouterDureeVideo(formData, file)
      const res = await fetch(`${API_BASE}/api/family/shared-gallery/${id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: formData
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.item) {
        setSharedItems(prev => prev.map(item => (item.id === id ? data.item : item)))
        loadOffreFamille()
      } else {
        avertirOffre(data, 'Le remplacement n\'a pas été enregistré')
      }
    } catch {
      alert(tr("Erreur de connexion au serveur"))
    }
  }

  // Suppression depuis la galerie (déjà confirmée une fois pour toute la sélection)
  const supprimerMediasGalerie = async (ids: string[]) => {
    const token = localStorage.getItem('token')
    const supprimes: string[] = []
    let echec = ''
    for (const id of ids) {
      try {
        const res = await fetch(`${API_BASE}/api/family/shared-gallery/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
        if (res.ok) supprimes.push(id)
        else echec = (await res.json().catch(() => ({}))).message || 'Erreur lors de la suppression'
      } catch { echec = 'Erreur de connexion au serveur' }
    }
    if (supprimes.length) { setSharedItems(prev => prev.filter(item => !supprimes.includes(item.id))); loadOffreFamille() }
    if (echec) alert(echec)
  }



  // Sauvegarde des gérants désignés depuis l'arbre
  const sauvegarderChefs = async () => {
    if (!newGerant1 && !newGerant2 && !newConseiller) return
    setSavingChefs(true)
    setMsgChefs('')
    const token = localStorage.getItem('token')
    try {
      if (newGerant1 || newGerant2) {
        const r = await fetch(`${API_BASE}/api/family-fund/gerants`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gerant1NumeroH: newGerant1 || fund?.gerant1 || '',
            gerant2NumeroH: newGerant2 || fund?.gerant2 || ''
          })
        })
        const d = await r.json()
        if (!d.success) { setMsgChefs(d.message); setSavingChefs(false); return }
      }
      if (newConseiller) {
        const r = await fetch(`${API_BASE}/api/family-fund/conseiller`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ conseillerNumeroH: newConseiller })
        })
        const d = await r.json()
        if (!d.success) { setMsgChefs(d.message); setSavingChefs(false); return }
      }
      setMsgChefs(trHors('✅ Chefs désignés avec succès !'))
      setNewGerant1(''); setNewGerant2(''); setNewConseiller('')
      // Recharger le fonds
      const res = await fetch(`${API_BASE}/api/family-fund/mon-compte`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      if (data.success && data.existe) setFund(data.compte)
    } catch {
      setMsgChefs(trHors('Erreur de connexion.'))
    } finally {
      setSavingChefs(false)
    }
  }

  const ouvrirDetailDefunt = async (d: DefuntServeur) => {
    setDefuntDetail(d)
    setShowDefuntDetail(true)
    if (d.numeroHD) {
      setLoadingDefunt(true)
      try {
        const token = localStorage.getItem('token')
        const res = await fetch(`${API_BASE}/api/family-tree/deceased/${d.numeroHD}`, {
          headers: { Authorization: `Bearer ${token}` }
        })
        if (res.ok) {
          const data = await res.json()
          if (data.success) setDefuntDetail(data.deceased)
        }
      } catch { /* utilise les données locales */ }
      finally { setLoadingDefunt(false) }
    }
  }

  const signalerDeces = async () => {
    if (!memberToReport || submittingDeces) return
    setSubmittingDeces(true)
    setMsgDeces('')
    const token = localStorage.getItem('token')
    try {
      const res = await fetch(`${API_BASE}/api/family-tree/report-death`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberNumeroH: memberToReport.numeroH,
          dateDeces: dateDeces || undefined,
          anneeDeces: anneeDeces || undefined,
          causeDeces: causeDeces || undefined
        })
      })
      const data = await res.json()
      if (data.success && data.pending) {
        // Signalement en attente de confirmation par un administrateur :
        // le membre reste dans l'arbre tant que le décès n'est pas confirmé.
        setMsgDeces(`⏳ ${data.message}`)
        setTimeout(() => {
          setShowDecesModal(false)
          setMemberToReport(null)
          setDateDeces('')
          setAnneeDeces('')
          setCauseDeces('')
          setMsgDeces('')
        }, 3000)
      } else if (data.success) {
        setMsgDeces(`✅ ${data.message}`)
        // Mettre à jour treeInfo localement
        setTreeInfo((prev) => {
          if (!prev) return prev
          return {
            ...prev,
            members: (prev.members || []).filter((m) => m.numeroH !== memberToReport.numeroH),
            deceasedMembers: [
              ...(prev.deceasedMembers || []),
              {
                numeroHD: data.numeroHD,
                prenom: memberToReport.prenom,
                nomFamille: memberToReport.nomFamille,
                photo: memberToReport.photo,
                anneeDeces: anneeDeces ? parseInt(anneeDeces) : new Date().getFullYear()
              }
            ]
          }
        })
        setTimeout(() => {
          setShowDecesModal(false)
          setMemberToReport(null)
          setDateDeces('')
          setAnneeDeces('')
          setCauseDeces('')
          setMsgDeces('')
        }, 2000)
      } else {
        setMsgDeces(trHors(data.message || 'Erreur'))
      }
    } catch {
      setMsgDeces(trHors('Erreur de connexion.'))
    } finally {
      setSubmittingDeces(false)
    }
  }

  const isVideo = (url: string) => /\.(mp4|webm|ogg|mov|avi)(\?|$)/i.test(url)

  // Gérer les URLs base64 (data:...), absolues (http...) et relatives (/uploads/...)
  const buildMediaUrl = (url: string) => (url.startsWith('http') || url.startsWith('data:') ? url : `${API_BASE}${url}`)

  // Rencontre en PREMIER comme demandé
  const ALBUM_CONFIG = [
    { key: 'rencontre' as const, label: 'Rencontre', emoji: '🤝' },
    { key: 'bapteme'  as const,  label: 'Baptême',   emoji: '🕊️' },
    { key: 'mariage'  as const,  label: 'Mariage',   emoji: '💍' },
    { key: 'deces'    as const,  label: 'Décès',     emoji: '🕯️' },
  ]

  const albums = useMemo(() => {
    const keys = ['rencontre', 'bapteme', 'mariage', 'deces'] as const
    const a: Record<string, GalleryItem[]> = {}
    for (const k of keys) a[k] = []
    for (const item of sharedItems) {
      const k = (item.album || 'rencontre') as string
      if (!a[k]) a[k] = []
      a[k].push(item)
    }
    return a
  }, [sharedItems])

  return (
    <div className={accueil ? "" : "max-w-6xl mx-auto px-2 sm:px-4 pb-6 pt-1"}>

        {activeTab === 'arbre-conjoint' && partner && (
          <FamilleConjoint partner={partner} onRetour={() => setActiveTab('arbre')} />
        )}

        {activeTab === 'arbre' && (
          <>
            {!accueil && partner && (
              <button
                type="button"
                onClick={() => setActiveTab('arbre-conjoint')}
                className="mb-3 inline-flex items-center gap-1.5 text-xs font-bold text-pink-600 hover:text-pink-700"
              >
                {partner.photo
                  ? <img src={partner.photo} alt={partner.prenom} className="w-5 h-5 rounded-full object-cover" />
                  : <span>💑</span>
                }
                {t('heritage.view_partner_tree')} {partner.prenom}
              </button>
            )}

            {/* ─── Numéro de sang familial ─── */}
            {accueil ? null : treeInfo?.familyCode ? (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 mb-4 flex items-center gap-3">
                <span className="text-2xl">🩸</span>
                <div className="flex-1">
                  <p className="font-black text-sm text-indigo-900">{t('heritage.blood_number_title')}</p>
                  <p className="text-xs text-indigo-600 mt-0.5">{t('heritage.blood_number_desc')}</p>
                </div>
                <div className="text-right">
                  <span className="font-black text-xl text-indigo-800 tracking-widest">{treeInfo.familyCode}</span>
                  {treeInfo.bloodNumber && (
                    <p className="text-xs text-indigo-500">{t('heritage.blood_number_label')}{treeInfo.bloodNumber}</p>
                  )}
                </div>
              </div>
            ) : treeInfo?.codePaiementRequis ? (
              <ActivationArbreCard treeId={treeInfo.id} apiBase={API_BASE} />
            ) : null}

            {/* ─── Chefs de lignée ─── */}
            {!accueil && fund && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 mb-3">
                <button
                  type="button"
                  onClick={() => { setShowDesignerChefs(v => !v); setMsgChefs('') }}
                  className="w-full flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-base leading-none">👑</span>
                    <p className="text-xs font-bold text-amber-900">{t('heritage.chefs_title')}</p>
                  </div>
                  {(() => {
                    const chefs = [
                      { role: 'Patriarche',   label: t('heritage.role_patriarche'),   nom: fund.conseillerNom, photo: fund.conseillerPhoto, color: '#92400e' },
                      { role: 'Porte-parole', label: t('heritage.role_porte_parole'), nom: fund.gerant1Nom,    photo: fund.gerant1Photo,    color: '#1e40af' },
                      { role: 'Délégué',      label: t('heritage.role_delegue'),      nom: fund.gerant2Nom,    photo: fund.gerant2Photo,    color: '#374151' },
                    ]
                    return (
                      <div className="flex items-center gap-4">
                        {chefs.map(chef => (
                          <div key={chef.role} className="flex flex-col items-center gap-0.5">
                            {chef.photo
                              ? <img src={chef.photo} alt={chef.nom || chef.label} className="w-8 h-8 rounded-full object-cover border-2 border-white shadow-sm" />
                              : <div className="w-8 h-8 rounded-full bg-white border border-amber-200 flex items-center justify-center text-xs font-bold shadow-sm" style={{ color: chef.color }}>
                                  {chef.nom ? chef.nom.charAt(0) : '—'}
                                </div>
                            }
                            <span className="text-[10px] text-gray-500 leading-tight">{tr(chef.label)}</span>
                          </div>
                        ))}
                        <span className="text-amber-600 text-xs">{showDesignerChefs ? '▲' : '▼'}</span>
                      </div>
                    )
                  })()}
                </button>
                {showDesignerChefs && (
                  <div className="mt-4 space-y-3 border-t border-amber-200 pt-4">
                    {(fund.estAdmin || !fund.gerant1) && (
                      <>
                        <p className="text-xs text-amber-800 font-semibold">{tr("Entrez le numéro H du membre à désigner. Laissez vide pour conserver l'actuel.")}</p>
                        {fund.estAdmin && (
                          <div>
                            <label className="text-xs font-bold text-amber-800 block mb-1">{tr("🦁 Patriarche — Chef à vie (actuel :")}{" "}{fund.conseillerNom || 'aucun'})</label>
                            <input type="text" value={newConseiller} onChange={e => setNewConseiller(e.target.value)} placeholder={tr("Numéro H du Patriarche (le plus âgé)")} className="w-full rounded-xl border border-amber-200 px-3 py-2 text-sm outline-none focus:border-amber-400 bg-white" />
                          </div>
                        )}
                        <div>
                          <label className="text-xs font-bold text-gray-700 block mb-1">{tr("🎙️ Porte-parole (actuel :")}{" "}{fund.gerant1 ? `#${fund.gerant1}` : tr("aucun")})</label>
                          <input type="text" value={newGerant1} onChange={e => setNewGerant1(e.target.value)} placeholder={tr("Numéro H du nouveau Porte-parole")} className="w-full rounded-xl border border-amber-200 px-3 py-2 text-sm outline-none focus:border-amber-400 bg-white" />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-700 block mb-1">{tr("🤲 Délégué (actuel :")}{" "}{fund.gerant2 ? `#${fund.gerant2}` : tr("aucun")})</label>
                          <input type="text" value={newGerant2} onChange={e => setNewGerant2(e.target.value)} placeholder={tr("Numéro H du nouveau Délégué")} className="w-full rounded-xl border border-amber-200 px-3 py-2 text-sm outline-none focus:border-amber-400 bg-white" />
                        </div>
                        {msgChefs && (
                          <p className={`text-xs font-semibold text-center rounded-lg px-3 py-2 ${msgChefs.includes('✅') ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'}`}>{msgChefs}</p>
                        )}
                        <button onClick={sauvegarderChefs} disabled={savingChefs || (!newGerant1 && !newGerant2 && !newConseiller)} className="w-full py-2.5 rounded-xl text-white font-bold text-sm disabled:opacity-50" style={{ background: 'linear-gradient(135deg,#d97706,#b45309)' }}>
                          {savingChefs ? tr("Enregistrement...") : tr("👑 Confirmer la désignation")}
                        </button>
                      </>
                    )}
                    {!fund.estAdmin && fund.gerant1 && (
                      <p className="text-xs text-amber-700 text-center">{tr("Seuls les administrateurs actuels peuvent changer les chefs.")}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ─── Filtre vivants / décédés ─── */}
            {!accueil && treeInfo && (
              <div className="mb-4">
                {/* Le choix Vivants / Décédés / Tous est dans le menu du bouton Zoom de l'arbre */}
                {/* Les vivants sont dans l'arbre lui-même (une case par personne) : plus de
                    liste de cartes en double au-dessus. « Signaler décès » est dans la fiche
                    qui s'ouvre en touchant une case. */}
                {/* Liste membres décédés — cliquables pour voir les détails */}
                {(filtreArbre === 'defunts' || filtreArbre === 'tous') && (treeInfo.deceasedMembers || []).length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mb-4">
                    {(treeInfo.deceasedMembers || []).map((d) => (
                      <button
                        key={d.numeroHD}
                        onClick={() => ouvrirDetailDefunt(d)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-gray-200 bg-gray-50 p-2 text-center opacity-75 hover:opacity-100 hover:border-gray-400 hover:shadow transition-all cursor-pointer"
                      >
                        {d.photo
                          ? <img src={d.photo} alt={d.prenom} className="w-10 h-10 rounded-full object-cover border-2 border-gray-300 grayscale" />
                          : <div className="w-10 h-10 rounded-full bg-gray-300 flex items-center justify-center font-bold text-gray-600">{(d.prenom || '?').charAt(0)}</div>
                        }
                        <p className="text-[11px] font-bold text-gray-700 truncate w-full">{d.prenom} {d.nomFamille}</p>
                        <p className="text-[9px] text-gray-400">🕯️ {d.anneeDeces || 'Décédé'}</p>
                        <p className="text-[9px] text-indigo-400 font-mono">#{d.numeroHD}</p>
                        <p className="text-[9px] text-gray-400">{tr("Voir détails →")}</p>
                      </button>
                    ))}
                  </div>
                )}

                {filtreArbre === 'defunts' && (treeInfo.deceasedMembers || []).length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-4">{tr("Aucun membre décédé enregistré dans cet arbre.")}</p>
                )}
              </div>
            )}

            <ArbreGenealogique
              vue={accueil ? 'accueil' : 'complet'}
              userData={enhancedUser}
              cercleCounts={cercleCounts}
              filtres={treeInfo ? {
                valeur: filtreArbre,
                onChange: (cle) => setFiltreArbre(cle as 'vivants' | 'defunts' | 'tous'),
                options: [
                  { cle: 'vivants', libelle: trHors("🌿 Vivants ({a})", { a: (treeInfo.members || []).length }) },
                  { cle: 'defunts', libelle: trHors("🕯️ Décédés ({a})", { a: (treeInfo.deceasedMembers || []).length }) },
                  { cle: 'tous', libelle: '📋 Tous' },
                ],
              } : undefined}
              onOpenGallery={openGallery}
              onSignalerDeces={(m) => {
                // Seulement un vrai membre de l'arbre (jamais soi-même)
                const membre = (treeInfo?.members || []).find((x) => x.numeroH === m.numeroH)
                if (!membre || membre.numeroH === effectiveUser.numeroH) return
                setMemberToReport(membre); setShowDecesModal(true); setMsgDeces('')
              }}
              treeHidden={treeHidden}
              onTreeHiddenChange={async (newList) => {
                setTreeHidden(newList)
                const token = localStorage.getItem('token')
                if (!token) return
                try {
                  const res = await fetch(`${API_BASE}/api/auth/me/tree-hidden`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ treeHidden: newList })
                  })
                  if (res.ok) {
                    const data = await res.json()
                    if (data.success && Array.isArray(data.treeHidden)) setTreeHidden(data.treeHidden)
                  }
                } catch {
                  const refetch = await fetch(`${API_BASE}/api/auth/me/tree-hidden`, { headers: { Authorization: `Bearer ${token}` } })
                  if (refetch.ok) {
                    const data = await refetch.json()
                    if (data.success && Array.isArray(data.treeHidden)) setTreeHidden(data.treeHidden)
                  }
                }
              }}
            />
          </>
        )}

      {/* ── MODAL DÉTAIL DÉFUNT ── */}
      {showDefuntDetail && defuntDetail && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setShowDefuntDetail(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Header gris */}
            <div className="bg-gray-800 text-white px-5 py-4 flex items-center gap-3">
              {defuntDetail.photo
                ? <img src={defuntDetail.photo} alt={defuntDetail.prenom} className="w-14 h-14 rounded-full object-cover border-2 border-gray-600 grayscale" />
                : <div className="w-14 h-14 rounded-full bg-gray-600 flex items-center justify-center text-2xl font-bold">{(defuntDetail.prenom || '?').charAt(0)}</div>
              }
              <div className="flex-1">
                <p className="font-black text-lg leading-tight">{defuntDetail.prenom} {defuntDetail.nomFamille}</p>
                <p className="text-gray-400 text-xs font-mono mt-0.5">#{defuntDetail.numeroHD}</p>
                <p className="text-gray-300 text-xs mt-1">{tr("🕯️ Défunt")}</p>
              </div>
              <button onClick={() => setShowDefuntDetail(false)} className="w-8 h-8 rounded-full bg-gray-700 hover:bg-gray-600 flex items-center justify-center text-gray-300">✕</button>
            </div>

            {loadingDefunt ? (
              <div className="flex items-center justify-center py-10">
                <div className="w-8 h-8 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <div className="p-5 space-y-3">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {defuntDetail.dateNaissance && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                      <p className="text-gray-400 mb-0.5">{tr("Naissance")}</p>
                      <p className="font-bold text-gray-800">{new Date(defuntDetail.dateNaissance).toLocaleDateString(localeDate())}</p>
                    </div>
                  )}
                  {(defuntDetail.dateDeces || defuntDetail.anneeDeces) && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                      <p className="text-gray-400 mb-0.5">{tr("Décès")}</p>
                      <p className="font-bold text-gray-800">
                        {defuntDetail.dateDeces ? new Date(defuntDetail.dateDeces).toLocaleDateString(localeDate()) : defuntDetail.anneeDeces}
                      </p>
                    </div>
                  )}
                  {defuntDetail.lieuDeces && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                      <p className="text-gray-400 mb-0.5">{tr("Lieu du décès")}</p>
                      <p className="font-bold text-gray-800">{defuntDetail.lieuDeces}</p>
                    </div>
                  )}
                  {defuntDetail.causeDeces && (
                    <div className="rounded-xl bg-red-50 border border-red-100 px-3 py-2">
                      <p className="text-red-400 mb-0.5">{tr("Cause du décès")}</p>
                      <p className="font-bold text-red-700">{defuntDetail.causeDeces}</p>
                    </div>
                  )}
                  {defuntDetail.religion && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                      <p className="text-gray-400 mb-0.5">{tr("Religion")}</p>
                      <p className="font-bold text-gray-800">{defuntDetail.religion}</p>
                    </div>
                  )}
                  {defuntDetail.ethnie && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                      <p className="text-gray-400 mb-0.5">{tr("Ethnie")}</p>
                      <p className="font-bold text-gray-800">{defuntDetail.ethnie}</p>
                    </div>
                  )}
                  {(defuntDetail.pays || defuntDetail.regionOrigine) && (
                    <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2 col-span-2">
                      <p className="text-gray-400 mb-0.5">{tr("Origine")}</p>
                      <p className="font-bold text-gray-800">{[defuntDetail.regionOrigine, defuntDetail.pays].filter(Boolean).join(', ')}</p>
                    </div>
                  )}
                  {defuntDetail.generation && (
                    <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-3 py-2">
                      <p className="text-indigo-400 mb-0.5">{tr("Génération")}</p>
                      <p className="font-bold text-indigo-700">{defuntDetail.generation}</p>
                    </div>
                  )}
                  {defuntDetail.decet && (
                    <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-3 py-2">
                      <p className="text-indigo-400 mb-0.5">{tr("Décet")}</p>
                      <p className="font-bold text-indigo-700">{defuntDetail.decet}</p>
                    </div>
                  )}
                </div>

                {(defuntDetail.numeroHPere || defuntDetail.numeroHMere) && (
                  <div className="rounded-xl bg-amber-50 border border-amber-100 px-3 py-2 text-xs">
                    <p className="text-amber-600 font-semibold mb-1">{tr("Parents")}</p>
                    {defuntDetail.numeroHPere && <p className="text-gray-700">{tr("Père :")}{" "}<span className="font-mono font-bold">#{hideIncrement(defuntDetail.numeroHPere)}</span></p>}
                    {defuntDetail.numeroHMere && <p className="text-gray-700">{tr("Mère :")}{" "}<span className="font-mono font-bold">#{hideIncrement(defuntDetail.numeroHMere)}</span></p>}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL SIGNALEMENT DE DÉCÈS ── */}
      {showDecesModal && memberToReport && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => { if (!submittingDeces) setShowDecesModal(false) }}>
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              {memberToReport.photo
                ? <img src={memberToReport.photo} alt={memberToReport.prenom} className="w-12 h-12 rounded-full object-cover grayscale border-2 border-gray-200" />
                : <div className="w-12 h-12 rounded-full bg-gray-200 flex items-center justify-center font-bold text-gray-600 text-lg">{(memberToReport.prenom || '?').charAt(0)}</div>
              }
              <div>
                <h3 className="font-black text-gray-900">{tr("Signaler un décès")}</h3>
                <p className="text-sm text-gray-600">{memberToReport.prenom} {memberToReport.nomFamille}</p>
              </div>
            </div>

            <p className="text-xs text-gray-500 mb-4 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {tr("Cette action est irréversible. Le compte sera fermé et un numéro de défunt (DM…) sera généré automatiquement.")}
            </p>

            <div className="space-y-3 mb-4">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">{tr("Date du décès")}</label>
                <input
                  type="date"
                  value={dateDeces}
                  onChange={e => { setDateDeces(e.target.value); if (e.target.value) setAnneeDeces(new Date(e.target.value).getFullYear().toString()) }}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">{tr("Année seulement (si date inconnue)")}</label>
                <input
                  type="number"
                  value={anneeDeces}
                  onChange={e => setAnneeDeces(e.target.value)}
                  placeholder={`Ex: ${new Date().getFullYear()}`}
                  min="1900"
                  max={new Date().getFullYear()}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">{tr("Cause du décès (optionnel)")}</label>
                <input
                  type="text"
                  value={causeDeces}
                  onChange={e => setCauseDeces(e.target.value)}
                  placeholder={tr("Ex: maladie, accident, vieillesse...")}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
                />
              </div>
            </div>

            {msgDeces && (
              <p className={`text-xs font-semibold text-center rounded-lg px-3 py-2 mb-3 ${msgDeces.includes('✅') ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'}`}>
                {msgDeces}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => { setShowDecesModal(false); setMsgDeces(''); setDateDeces(''); setAnneeDeces(''); setCauseDeces('') }}
                disabled={submittingDeces}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-700 font-semibold text-sm hover:bg-gray-50"
              >
                {tr("Annuler")}
              </button>
              <button
                onClick={signalerDeces}
                disabled={submittingDeces || (!dateDeces && !anneeDeces)}
                className="flex-1 py-2.5 rounded-xl bg-gray-800 text-white font-bold text-sm hover:bg-gray-700 disabled:opacity-50"
              >
                {submittingDeces ? tr("Enregistrement...") : tr("🕯️ Confirmer le décès")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── GALERIE FAMILLE : comme la galerie d'un téléphone ──
           1. les albums en grandes vignettes ; 2. un album ouvert = ses photos
           sur toute la largeur ; 3. une photo ouverte en plein écran
           (GalerieAlbum). Supprimer reste caché dans le menu « ⋮ ». */}
      {showGallery && (() => {
        const albumCfg = ALBUM_CONFIG.find(c => c.key === activeAlbum)
        const fermerGalerie = () => { setShowGallery(false); setGalleryView('list') }
        return (
        <div className="fixed inset-0 bg-white flex flex-col z-[60]">

          <div
            className="flex items-center gap-2 px-3 py-2.5 bg-white text-gray-900 border-b border-gray-200 flex-shrink-0"
            style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
          >
            <button
              type="button"
              onClick={() => (galleryView === 'detail' ? setGalleryView('list') : fermerGalerie())}
              aria-label={t('btn.back')}
              className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 active:bg-gray-200 text-2xl leading-none flex-shrink-0"
            >
              ←
            </button>
            <h3 className="flex-1 min-w-0 text-base font-bold truncate">
              {galleryView === 'detail' && albumCfg
                ? `${albumCfg.emoji} ${albumCfg.label}`
                : `📷 ${t('heritage.gallery_title')}`}
            </h3>
            {galleryView === 'detail' && (
              <label
                className={`cursor-pointer flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold flex-shrink-0 ${
                  uploading ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-blue-600 text-white active:scale-95'
                }`}
              >
                {uploading ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    {tr("Envoi...")}
                  </>
                ) : (
                  <>{tr("＋ Ajouter")}</>
                )}
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className="hidden"
                  disabled={uploading}
                  onChange={async e => {
                    const files = Array.from(e.target.files || [])
                    for (const file of files) {
                      if (!(await uploadToSharedGallery(file))) break
                    }
                    e.target.value = ''
                  }}
                />
              </label>
            )}
          </div>

          {sharedLoading ? (
            <div className="flex-1 flex items-center justify-center bg-white">
              <div className="flex flex-col items-center gap-3 text-gray-500">
                <div className="w-10 h-10 border-2 border-gray-500 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm">{tr("Chargement...")}</span>
              </div>
            </div>
          ) : galleryView === 'list' ? (
            /* 1. Les albums */
            <div className="flex-1 overflow-y-auto p-3">
              <OffreGalerie offre={offreFamille} className="mb-3" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {ALBUM_CONFIG.map(cfg => {
                  const albumItems = albums[cfg.key] || []
                  const count = albumItems.length
                  const thumb = albumItems[0]
                  return (
                    <button
                      key={cfg.key}
                      type="button"
                      onClick={() => { setActiveAlbum(cfg.key); setGalleryView('detail') }}
                      className="text-left active:scale-[0.98] transition-transform"
                    >
                      <div className="aspect-square rounded-2xl overflow-hidden bg-gray-100 shadow-sm">
                        {thumb ? (
                          thumb.type === 'video' || isVideo(thumb.url) ? (
                            <video src={buildMediaUrl(thumb.url)} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                          ) : (
                            <img src={buildMediaUrl(thumb.url)} alt={cfg.label} loading="lazy" className="w-full h-full object-cover" />
                          )
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-5xl opacity-40">{cfg.emoji}</div>
                        )}
                      </div>
                      <p className="mt-1.5 px-0.5 text-sm font-bold text-gray-900 truncate">{cfg.emoji} {tr(cfg.label)}</p>
                      <p className="px-0.5 text-xs text-gray-500">{count === 0 ? tr("Vide") : tr("{n} élément(s)", { n: count })}</p>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            /* 2. Les photos de l'album, sur toute la largeur */
            <div className="flex-1 overflow-y-auto">
              <div className="p-2"><OffreGalerie offre={offreFamille} /></div>
              <GalerieAlbum
                elements={(albums[activeAlbum] || []).map((item) => ({
                  cle: item.id, url: buildMediaUrl(item.url), video: item.type === 'video' || isVideo(item.url),
                  auteur: item.uploaderName, supprimable: item.uploaderNumeroH === user?.numeroH,
                }))}
                onSupprimer={supprimerMediasGalerie}
                onRemplacer={remplacerMediaGalerie}
                vide={
                  <div className="flex flex-col items-center justify-center py-20 px-6 text-center text-gray-600">
                    <span className="text-7xl mb-4 opacity-30">{albumCfg?.emoji}</span>
                    <p className="text-sm font-medium text-gray-500">{t('heritage.gallery_empty')}</p>
                    <p className="text-xs text-gray-500 mt-1">{tr("Appuyez sur « ＋ Ajouter » pour commencer")}</p>
                  </div>
                }
              />
            </div>
          )}
        </div>
        )
      })()}

      {/* ── MODAL APPEL WebRTC ─────────────────────────────────────────────── */}
    </div>
  )
}

/**
 * Famille du conjoint : rien pendant la première année du couple (règle de la
 * propriétaire), puis les membres de sa famille — en lecture seule. Seul le
 * conjoint y a accès (le serveur refuse tout autre membre).
 */
function FamilleConjoint({ partner, onRetour }: { partner: PartnerInfo; onRetour: () => void }) {
  const { tr } = useTraduction()
  const [etat, setEtat] = useState<{ chargement: boolean; data: ArbreConjoint | null; erreur: boolean }>({ chargement: true, data: null, erreur: false })
  useEffect(() => {
    let annule = false
    const token = localStorage.getItem('token')
    fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5002'}/api/family-tree/spouse-tree/${encodeURIComponent(partner.numeroH)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r): Promise<void> => { const d: ArbreConjoint | null = await r.json().catch((): null => null); if (!annule) setEtat({ chargement: false, data: r.ok ? d : null, erreur: !r.ok }) })
      .catch(() => { if (!annule) setEtat({ chargement: false, data: null, erreur: true }) })
    return () => { annule = true }
  }, [partner.numeroH])

  const membres = etat.data?.tree?.members || []
  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <button type="button" onClick={onRetour} className="text-sm font-semibold text-emerald-700 whitespace-nowrap shrink-0">{tr("← Mon arbre")}</button>
      </div>
      <div className="flex items-center gap-3 mb-4">
        {partner.photo && <img src={partner.photo} alt={partner.prenom} className="w-12 h-12 rounded-full object-cover border-2 border-pink-400" />}
        <h2 className="text-xl font-bold">{tr("💑 Famille de")}{" "}{partner.prenom} {partner.nomFamille}</h2>
      </div>
      {etat.chargement ? (
        <p className="text-gray-500">{tr("Chargement…")}</p>
      ) : etat.erreur || !etat.data ? (
        <p className="text-red-600">{tr("Impossible de charger la famille de votre conjoint(e). Réessayez.")}</p>
      ) : etat.data.accessLevel !== 'full' ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center">
          <div className="text-4xl mb-2">🔒</div>
          <p className="text-amber-900 font-semibold">
            {tr("La famille de")}{" "}{partner.prenom}{" "}{tr("sera visible après un an de couple, dans")}{" "}{etat.data.daysUntilFullAccess}{" "}{tr("jour(s).")}
          </p>
          <p className="text-sm text-amber-800 mt-2">
            {tr("En attendant, vous vous voyez l'un l'autre dans vos arbres, avec vos enfants. C'est une protection pour chaque famille.")}
          </p>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-500 mb-4">{membres.length}{" "}{tr("membre(s) — consultation seulement.")}</p>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-4">
            {membres.map((m) => (
              <div key={m.numeroH} className="text-center">
                {m.photo
                  ? <img src={m.photo} alt="" className="w-16 h-16 mx-auto rounded-full object-cover border-2 border-emerald-200" />
                  : <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center text-xl font-bold">{(m.prenom || '?').charAt(0)}</div>}
                <p className="mt-1 text-xs font-semibold text-gray-800">{m.prenom} {m.nomFamille}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
