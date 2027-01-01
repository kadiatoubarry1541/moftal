import { trHors } from "../i18n/traduction";
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BoutonAide } from '../components/AideMoftal'
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType, type LazyExoticComponent } from 'react'
import { FavorisDropdown, FavorisDropdownItem } from '../components/FavorisDropdown'
import { AdCarousel } from '../components/AdCarousel'
import { useI18n } from '../i18n/useI18n'
import { useTraduction } from '../i18n/traduction'
import { api } from '../utils/api'
import { getSessionUser, isAdmin } from '../utils/auth'
import { sortByProximity, getUserGeoContext, proximityLabel, type UserGeoContext } from '../utils/proximity'
import { libelleDistance } from '../utils/distance'
import { avecLibellesServices } from '../utils/libellesServices'
import { GESTION_VITRINE_PATHS } from '../utils/gestionVitrines'
import LogoEtablissement from '../components/LogoEtablissement'
import BoutonEcrirePro from '../components/BoutonEcrirePro'
import ErreurChargement from '../components/ErreurChargement'
import { SalesIcon } from '../components/icons/SalesIcon'
import { ServicesIntegreContext } from '../components/ServicesIntegre'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

// ─── Sous-pages : leur contenu reste le même, il s'affiche sous les filtres ───
const Sante = lazy(() => import('./Sante'))
const Securite = lazy(() => import('./Securite'))
const Juridique = lazy(() => import('./Juridique'))
const Immobilier = lazy(() => import('./Immobilier'))
const Education = lazy(() => import('./Education'))
const Commerce = lazy(() => import('./Commerce'))
const Entreprise = lazy(() => import('./Entreprise'))
const Journalistes = lazy(() => import('./Journalistes'))
const Science = lazy(() => import('./Science'))
const Fournisseurs = lazy(() => import('./Fournisseurs'))
const Restaurants = lazy(() => import('./Restaurants'))
const Transport = lazy(() => import('./Transport'))
const Beaute = lazy(() => import('./Beaute'))
const Artisans = lazy(() => import('./Artisans'))
const Reseau = lazy(() => import('./Reseau'))
const Vendeurs = lazy(() => import('./Vendeurs'))
const Producteurs = lazy(() => import('./Producteurs'))
const Mairie = lazy(() => import('./Mairie'))
// Échange : déplacé ici depuis l'accueil. Sa page ne change pas.
const Echange = lazy(() => import('../components/EchangesProfessionnel').then(m => ({ default: m.EchangesProfessionnel })))

interface Categorie {
  /** Dans l'adresse : /services?cat=… */
  id: string
  emoji: string
  /** Clé de traduction, sinon texte direct */
  cle?: string
  texte?: string
  /** Types de comptes pro de ce secteur */
  types: string[]
  Page: LazyExoticComponent<ComponentType> | ComponentType
  /** Page qui a sa propre recherche (Échange) : pas de recherche ni « Autour de moi » de Services */
  rechercheDansLaPage?: boolean
  /** Page réservée aux membres : le visiteur sans compte voit la liste des établissements */
  membres?: boolean
}

// Les 18 secteurs de Services, plus Mairie et ONG (venus de la liste des professionnels)
// et Échange (venu de l'accueil). Par défaut, ceux qu'on utilise chaque jour d'abord :
// Échanges, Santé, Transport, puis Éducation. Les favoris de chacun passent devant.
const CATEGORIES: Categorie[] = [
  { id: 'echange', emoji: '🔄', cle: 'nav.echanges', types: [], Page: Echange, rechercheDansLaPage: true },
  { id: 'sante', emoji: '🏥', cle: 'services.cat_sante', types: ['clinic', 'health_worker'], Page: Sante, membres: true },
  { id: 'transport', emoji: '🚌', cle: 'services.cat_transport', types: ['transport'], Page: Transport },
  { id: 'education', emoji: '🎓', cle: 'services.cat_education', types: ['school', 'madrasa'], Page: Education, membres: true },
  { id: 'securite', emoji: '🛡️', cle: 'services.cat_securite', types: ['security_agency'], Page: Securite, membres: true },
  { id: 'juridique', emoji: '⚖️', cle: 'services.cat_juridique', types: ['lawyer', 'legal_advisor'], Page: Juridique },
  { id: 'immobilier', emoji: '🏠', cle: 'services.cat_immobilier', types: ['broker'], Page: Immobilier },
  { id: 'commerce', emoji: '🏪', cle: 'services.cat_commerce', types: ['commerce'], Page: Commerce },
  { id: 'entreprise', emoji: '🏢', cle: 'services.cat_entreprise', types: ['enterprise'], Page: Entreprise },
  { id: 'journalistes', emoji: '📰', cle: 'services.cat_journalistes', types: ['journalist'], Page: Journalistes },
  { id: 'science', emoji: '🔬', cle: 'services.cat_science', types: ['scientist'], Page: Science, membres: true },
  { id: 'fournisseurs', emoji: '🚚', cle: 'services.cat_fournisseurs', types: ['supplier'], Page: Fournisseurs },
  { id: 'restaurants', emoji: '🍽️', cle: 'services.cat_restaurant', types: ['restaurant'], Page: Restaurants },
  { id: 'beaute', emoji: '💈', cle: 'services.cat_beaute', types: ['beauty'], Page: Beaute },
  { id: 'artisans', emoji: '🔧', cle: 'services.cat_artisanat', types: ['artisan'], Page: Artisans },
  { id: 'reseau', emoji: '🔗', cle: 'services.cat_reseau', types: ['reseau'], Page: Reseau },
  { id: 'vendeurs', emoji: '🛍️', cle: 'services.cat_vendeurs', types: ['vendor'], Page: Vendeurs },
  { id: 'producteurs', emoji: '🌾', cle: 'services.cat_producteurs', types: ['producer'], Page: Producteurs },
  { id: 'mairie', emoji: '🏛️', cle: 'heritage.tab_mairie', types: ['mairie'], Page: Mairie },
]

// Trois espaces partagent cette page, chacun avec ses seuls filtres :
// - Services (/services) : trouver un professionnel et prendre rendez-vous ;
// - Échanges (/echange) : acheter et vendre — la page Échanges, puis les commerçants,
//   fournisseurs, vendeurs et producteurs ;
// - Mairie (/mairie) : les mairies seules, ouvertes depuis Famille (état civil).
export type Espace = 'services' | 'echanges' | 'mairie'
const IDS_ECHANGES = ['echange', 'commerce', 'fournisseurs', 'vendeurs', 'producteurs']
const espaceDe = (id: string): Espace =>
  id === 'mairie' ? 'mairie' : IDS_ECHANGES.includes(id) ? 'echanges' : 'services'
const CHEMIN_ESPACE: Record<Espace, string> = { services: '/services', echanges: '/echange', mairie: '/mairie' }
// La catégorie montrée quand aucun filtre n'est choisi : la page Échanges, la page Mairie
const PAR_DEFAUT: Partial<Record<Espace, string>> = { echanges: 'echange', mairie: 'mairie' }

// Un favori est enregistré sous le chemin de son secteur (« /sante »), comme avant.
const favoriDe = (id: string) => `/${id}`

// Les favoris sont enregistrés sur le serveur. Cette clé ne sert plus qu'à
// reprendre, une seule fois, les favoris qu'un ancien téléphone gardait.
const ANCIENNE_CLE_FAVORIS = 'services_favorites'
const MAX_FAVORITES = 4

function anciensFavorisDuTelephone(numeroH: string): string[] {
  try {
    const raw = localStorage.getItem(`${ANCIENNE_CLE_FAVORIS}_${numeroH}`)
    const ids = raw ? JSON.parse(raw) : []
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string').slice(0, MAX_FAVORITES) : []
  } catch {
    return []
  }
}

function oublierAnciensFavoris(numeroH: string) {
  try { localStorage.removeItem(`${ANCIENNE_CLE_FAVORIS}_${numeroH}`) } catch { /* rien à oublier */ }
}

interface ProAccount {
  id: string
  type: string
  name: string
  description: string
  address: string
  city: string
  country: string
  /** Seulement pour les urgences : le serveur ne l'envoie pas pour les autres */
  phone?: string
  services: string[]
  specialties: string[]
  photo?: string
  tenant_code?: string | null
  /** « Autour de moi » : distance arrondie donnée par le serveur (mètres) */
  distanceM?: number
}

type EtatAutour =
  | { etape: 'recherche' }
  | { etape: 'ok'; lat: number; lng: number; rayonKm: number; accounts: ProAccount[] }
  | { etape: 'erreur'; message: string }

/** Position du visiteur, demandée seulement quand il touche « Autour de moi ». */
function maPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error(trHors('Votre appareil ne donne pas sa position.'))); return }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1
        ? trHors('Localisation refusée. Autorisez-la dans les réglages du navigateur pour voir ce qui est autour de vous.')
        : trHors('Position introuvable pour le moment. Sortez à découvert ou réessayez.'))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    )
  })
}

const categorieDuType = (type: string) => CATEGORIES.find(c => c.types.includes(type))

export default function Services({ espace = 'services' }: { espace?: Espace }) {
  const { t } = useI18n()
  const { tr } = useTraduction()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [connecte, setConnecte] = useState(false)
  const [favoriteIds, setFavoriteIds] = useState<string[]>([])
  const [erreurFavoris, setErreurFavoris] = useState('')

  // Les madrasas sont réunies avec les écoles (anciens liens)
  const catId = (searchParams.get('cat') || '').replace('madrasa', 'education')
  const ville = (searchParams.get('ville') || '').trim()
  // Les secteurs de cet espace (filtres) et celui qu'il montre par défaut
  const secteurs = CATEGORIES.filter(c => espaceDe(c.id) === espace && c.id !== PAR_DEFAUT[espace])
  const idDefaut = PAR_DEFAUT[espace]
  const categorie = secteurs.find(c => c.id === catId) || (idDefaut ? CATEGORIES.find(c => c.id === idDefaut) || null : null)
  // Un ancien lien vers un secteur qui a changé d'espace (ex. /services?cat=commerce)
  const espaceDuLien = catId && CATEGORIES.some(c => c.id === catId) ? espaceDe(catId) : espace
  const nomDe = (c: Categorie) => (c.cle ? t(c.cle) : tr(c.texte || ''))

  // Liste des établissements (« Tous », recherche, Autour de moi, mairie de sa ville)
  const [saisie, setSaisie] = useState('')
  const [recherche, setRecherche] = useState('')
  const [rawAccounts, setRawAccounts] = useState<ProAccount[]>([])
  const [loading, setLoading] = useState(false)
  const [erreurChargement, setErreurChargement] = useState(false)
  const [autour, setAutour] = useState<EtatAutour | null>(null)
  const autourOk = autour?.etape === 'ok' ? autour : null
  const [userGeo] = useState<UserGeoContext>(getUserGeoContext())
  const userIsAdmin = isAdmin(getSessionUser())

  const mairieDeMaVille = categorie?.id === 'mairie' && !!ville
  // Sans recherche ni « Autour de moi », un secteur montre sa propre page
  const visiteur = !getSessionUser()
  const modeListe = !categorie?.rechercheDansLaPage && (!categorie || (visiteur && !!categorie.membres) || !!recherche || !!autour || mairieDeMaVille)

  // Favoris lus sur le serveur ; ceux qu'un ancien téléphone gardait y sont
  // enregistrés une fois, puis oubliés du téléphone.
  useEffect(() => {
    let annule = false
    const sessionData = JSON.parse(localStorage.getItem('session_user') || '{}')
    const user = sessionData.userData || sessionData
    if (!user?.numeroH || !localStorage.getItem('token')) return
    setConnecte(true)
    if (espace !== 'services') return
    ;(async () => {
      const r = await api.lireFavorisServices().catch(() => ({ success: false, message: 'Connexion coupée : favoris indisponibles.' }) as Awaited<ReturnType<typeof api.lireFavorisServices>>)
      if (annule) return
      if (!r.success) { setErreurFavoris(trHors(r.message || 'Favoris indisponibles.')); return }
      if (r.favoris) {
        setFavoriteIds(r.favoris)
        oublierAnciensFavoris(user.numeroH)
        return
      }
      const anciens = anciensFavorisDuTelephone(user.numeroH)
      if (!anciens.length) return
      const envoi = await api.enregistrerFavorisServices(anciens)
      if (annule) return
      if (envoi.success) { setFavoriteIds(anciens); oublierAnciensFavoris(user.numeroH) }
    })()
    return () => { annule = true }
  }, [espace])

  // Enregistré sur le serveur ; en cas d'échec, le choix est annulé et un
  // message s'affiche (jamais un faux succès gardé seulement dans le téléphone)
  const toggleFavorite = async (id: string) => {
    if (!localStorage.getItem('token')) {
      setErreurFavoris(trHors('Connectez-vous pour enregistrer vos favoris.'))
      return
    }
    // Seuls les secteurs de Services restent en favoris
    const avant = favoriteIds.filter(f => secteurs.some(c => favoriDe(c.id) === f))
    let apres = avant
    if (avant.includes(id)) apres = avant.filter(f => f !== id)
    else if (avant.length < MAX_FAVORITES) apres = [...avant, id]
    if (apres === avant) return
    const ancien = favoriteIds
    setErreurFavoris('')
    setFavoriteIds(apres)
    const r = await api.enregistrerFavorisServices(apres)
    if (!r.success) {
      setFavoriteIds(ancien)
      setErreurFavoris(trHors(r.message || "Vos favoris n'ont pas pu être enregistrés."))
    }
  }

  // Filtres : « Tous », puis les favoris (dans l'ordre choisi), puis les autres
  // (les favoris ne concernent que Services)
  const avecFavoris = espace === 'services'
  const favorisCategories = avecFavoris ? favoriteIds
    .map(f => secteurs.find(c => favoriDe(c.id) === f))
    .filter((c): c is Categorie => !!c) : []
  const filtres = [...favorisCategories, ...secteurs.filter(c => !favorisCategories.includes(c))]

  const choisir = (id: string) => {
    setAutour(null)
    setRecherche('')
    setSaisie('')
    setSearchParams(id ? { cat: id } : {}, { replace: true })
    window.scrollTo({ top: 0 })
  }

  // Retour : vers la page d'où l'on vient (ex. Famille → Mairie), sinon l'accueil
  const retour = () => {
    if ((location.state as { depuis?: string } | null)?.depuis) navigate(-1)
    else navigate('/compte')
  }

  const chargerTous = async () => {
    setLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/professionals/approved`)
      const data = await res.json()
      if (data.success) setRawAccounts((data.accounts || []).map(avecLibellesServices))
      setErreurChargement(!data.success)
    } catch {
      setErreurChargement(true)
    } finally {
      setLoading(false)
    }
  }

  const chercher = async (q: string) => {
    setLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/professionals/search?q=${encodeURIComponent(q)}&type=`)
      const data = await res.json()
      if (data.success) setRawAccounts((data.accounts || []).map(avecLibellesServices))
      setErreurChargement(!data.success)
    } catch {
      setErreurChargement(true)
    } finally {
      setLoading(false)
    }
  }

  // La liste n'est chargée que quand elle est affichée
  useEffect(() => {
    if (!modeListe || autour) return
    if (recherche) chercher(recherche)
    else chargerTous()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [modeListe, recherche])

  const lancerRecherche = () => {
    setAutour(null)
    setRecherche(saisie.trim())
  }

  /** Établissements autour du visiteur. Sa position sert au calcul et n'est pas enregistrée. */
  const chercherAutour = async () => {
    setAutour({ etape: 'recherche' })
    try {
      const { lat, lng } = await maPosition()
      const params = new URLSearchParams({ lat: String(lat), lng: String(lng) })
      if (categorie && categorie.types.length === 1) params.set('type', categorie.types[0])
      const res = await fetch(`${API_BASE}/api/professionals/autour?${params}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(trHors(data.message || 'Recherche impossible pour le moment. Réessayez.'))
      setAutour({ etape: 'ok', lat, lng, rayonKm: data.rayonKm, accounts: (data.accounts || []).map(avecLibellesServices) })
    } catch (e) {
      setAutour({ etape: 'erreur', message: e instanceof Error && e.message !== 'Failed to fetch' ? e.message : trHors('Connexion impossible. Vérifiez votre internet et réessayez.') })
    }
  }

  const accounts = useMemo(() => {
    let liste = autourOk ? autourOk.accounts : rawAccounts
    if (categorie) liste = liste.filter(p => categorie.types.includes(p.type))
    // « Tous » : seulement les secteurs de cet espace (les ONG ne sont que dans Solidarité)
    else liste = liste.filter(p => secteurs.some(c => c.types.includes(p.type)))
    if (mairieDeMaVille) {
      const v = ville.toLowerCase()
      liste = liste.filter(p => {
        const c = (p.city || '').toLowerCase().trim()
        return !!c && (c.includes(v) || v.includes(c))
      })
    }
    if (autourOk) return liste
    liste = sortByProximity(liste, userGeo)
    // Dans « Tous » : les établissements des secteurs favoris d'abord
    if (!categorie && favoriteIds.length) {
      const rang = (p: ProAccount) => {
        const c = categorieDuType(p.type)
        const i = c ? favoriteIds.indexOf(favoriDe(c.id)) : -1
        return i === -1 ? MAX_FAVORITES : i
      }
      liste = liste.map((p, i) => ({ p, i })).sort((a, b) => rang(a.p) - rang(b.p) || a.i - b.i).map(x => x.p)
    }
    return liste
  // eslint-disable-next-line react-hooks/exhaustive-deps -- secteurs ne dépend que de l'espace
  }, [rawAccounts, autourOk, categorie, mairieDeMaVille, ville, userGeo, favoriteIds, espace])

  const badgeDe = (pro: ProAccount) =>
    pro.distanceM != null ? { text: tr("à {d}", { d: libelleDistance(pro.distanceM) }), color: '#047857' } : proximityLabel(pro, userGeo)

  const PageCategorie = categorie?.Page

  if (espaceDuLien !== espace) {
    const params = new URLSearchParams(searchParams)
    if (catId === PAR_DEFAUT[espaceDuLien]) params.delete('cat')
    const q = params.toString()
    return <Navigate to={`${CHEMIN_ESPACE[espaceDuLien]}${q ? `?${q}` : ''}`} state={location.state} replace />
  }

  const titreEspace = espace === 'echanges' ? (t('nav.echanges') || 'Échanges')
    : espace === 'mairie' ? t('heritage.tab_mairie')
    : t('services.title')

  return (
    <>
      <div className="sticky top-0 z-40">
        {/* 1. En-tête de Services */}
        <header style={{ background: '#0f172a', borderBottom: '2px solid #1e293b', boxShadow: '0 2px 12px rgba(0,0,0,0.3)' }}>
          <div className="max-w-3xl lg:max-w-6xl mx-auto flex items-center gap-2" style={{ padding: '0 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                onClick={retour}
                aria-label={t('services.back_aria')}
                style={{ background: 'none', color: 'white', border: 'none', padding: 0, cursor: 'pointer', fontSize: 34, fontWeight: 700, lineHeight: 1, opacity: 1 }}
              >
                ‹
              </button>
              <h1 style={{ color: 'white', fontWeight: 800, fontSize: 18, letterSpacing: '-0.2px', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                {/* Le logo de l'espace (enregistré dans le projet), en blanc sur l'en-tête de couleur */}
                {espace === 'echanges'
                  ? <SalesIcon size={22} className="text-white" />
                  : espace === 'mairie'
                    ? <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>🏛️</span>
                    : <img src="/icones/services.svg" alt="" width={22} height={22} style={{ width: 22, height: 22, filter: 'brightness(0) invert(1)' }} />}
                {titreEspace}
              </h1>
            </div>
            {/* Très petit téléphone : pas la place pour lire l'annonce ici */}
            <div className="@container flex-1 min-w-0 h-[74px] lg:max-w-2xl lg:mx-auto">
              <div className="hidden @min-[130px]:block w-full h-full"><AdCarousel compact /></div>
            </div>
            {connecte && avecFavoris && (
              <FavorisDropdown
                headerLabel={`${t('services.favorites_label')} (${favorisCategories.length}/${MAX_FAVORITES})`}
                ariaLabel={t('services.favorites_aria')}
                title={t('services.favorites_label')}
                widthClassName="w-56"
              >
                {() => secteurs.map(c => {
                  const id = favoriDe(c.id)
                  const isSelected = favoriteIds.includes(id)
                  const disabled = !isSelected && favorisCategories.length >= MAX_FAVORITES
                  return (
                    <FavorisDropdownItem
                      key={c.id}
                      icon={<span className="text-base leading-none">{c.emoji}</span>}
                      label={nomDe(c)}
                      selected={isSelected}
                      disabled={disabled}
                      multi
                      onClick={() => toggleFavorite(id)}
                    />
                  )
                })}
              </FavorisDropdown>
            )}
            {/* Aide : les renseignements de Moftal, pour nous contacter vite */}
            {espace !== 'mairie' && <BoutonAide />}
          </div>
        </header>

        {/* 2. Recherche, filtres et « Autour de moi » (comme la liste des professionnels) */}
        <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
          <div className="max-w-3xl lg:max-w-6xl mx-auto px-3 pt-2.5 pb-2 flex flex-col gap-2">
            {!categorie?.rechercheDansLaPage && (
            <form
              role="search"
              className="flex gap-2"
              onSubmit={(e) => { e.preventDefault(); lancerRecherche() }}
            >
              <label htmlFor="recherche-services" className="sr-only">{tr('Rechercher')}</label>
              <input
                id="recherche-services"
                type="search"
                value={saisie}
                onChange={e => { setSaisie(e.target.value); if (!e.target.value.trim() && recherche) setRecherche('') }}
                placeholder={categorie
                  ? tr('Rechercher dans {secteur}…', { secteur: nomDe(categorie) })
                  : tr('Rechercher un nom, une ville…')}
                className="flex-1 min-w-0 min-h-[44px] px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:ring-2 focus:ring-blue-500"
              />
              <button type="submit" aria-label={tr('Lancer la recherche')} className="min-h-[44px] w-12 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors">
                🔍
              </button>
            </form>
            )}

            {espace !== 'mairie' && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin" role="tablist" aria-label={tr('Catégories')}>
              <button
                type="button"
                role="tab"
                aria-selected={!catId || categorie?.id === idDefaut}
                onClick={() => choisir('')}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors ${
                  !catId || categorie?.id === idDefaut ? 'bg-blue-600 text-white border-blue-600' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                }`}
              >
                📋 {tr('Tous')}
              </button>
              {filtres.map(c => {
                const actif = categorie?.id === c.id
                const favori = avecFavoris && favoriteIds.includes(favoriDe(c.id))
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={actif}
                    onClick={() => choisir(c.id)}
                    className={`flex-shrink-0 flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors ${
                      actif
                        ? 'bg-blue-600 text-white border-blue-600'
                        : favori
                          ? 'bg-amber-50 text-gray-800 border-amber-300 dark:bg-amber-900/30 dark:text-amber-100 dark:border-amber-700'
                          : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    {favori && <span aria-label={tr('Favori')}>⭐</span>}
                    <span>{c.emoji}</span> {nomDe(c)}
                  </button>
                )
              })}
            </div>
            )}

            {!mairieDeMaVille && !categorie?.rechercheDansLaPage && (
              <div className="flex items-center gap-2">
                {autourOk ? (
                  <>
                    <span className="flex-1 min-w-0 text-xs text-emerald-800 dark:text-emerald-200">
                      📍 {tr('Autour de vous, dans un rayon de {km} km', { km: String(autourOk.rayonKm) })}
                    </span>
                    <button type="button" onClick={() => setAutour(null)} className="flex-shrink-0 min-h-[36px] px-3 border border-gray-300 dark:border-gray-600 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200">
                      ✕ {tr('Fermer')}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={chercherAutour}
                      disabled={autour?.etape === 'recherche'}
                      className="flex-shrink-0 min-h-[36px] px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-sm font-bold transition-colors"
                    >
                      {autour?.etape === 'recherche' ? `⏳ ${tr('Recherche…')}` : `📍 ${tr('Autour de moi')}`}
                    </button>
                    {(userGeo.city || userGeo.country) && (
                      <span className="text-[11px] text-gray-600 dark:text-gray-400 leading-tight">
                        {tr('Triée selon votre lieu de résidence ({lieu})', { lieu: userGeo.city || userGeo.country || '' })}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {erreurFavoris && (
        <p role="alert" className="max-w-3xl mx-3 sm:mx-auto mt-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
          ⚠️ {erreurFavoris}
        </p>
      )}

      {/* 3. Contenu */}
      {modeListe ? (
        <div className="w-full max-w-3xl lg:max-w-6xl mx-auto px-3 pt-3 pb-6 flex flex-col gap-2.5">
          {autour?.etape === 'erreur' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{autour.message}</div>
          )}

          {mairieDeMaVille && (
            <div className="flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <span className="text-xl">🏛️</span>
              <div>
                <p className="text-sm font-bold text-blue-900">
                  {tr('Mairie de votre sous-préfecture :')} <span className="capitalize">{ville}</span>
                </p>
                <p className="text-xs text-blue-700">{tr('Seule la mairie de votre sous-préfecture est affichée')}</p>
              </div>
            </div>
          )}

          {recherche && (
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {tr('Résultats pour « {mot} »', { mot: recherche })}
              {' · '}
              <button type="button" className="font-semibold text-blue-700 underline" onClick={() => { setSaisie(''); setRecherche('') }}>
                {tr('Effacer')}
              </button>
            </p>
          )}

          {!categorie && !recherche && !autourOk && favorisCategories.length > 0 && (
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
              ⭐ {tr("Vos favoris d'abord :")} {favorisCategories.map(c => nomDe(c)).join(', ')}
            </p>
          )}

          <ErreurChargement visible={erreurChargement && !loading && !autourOk} onRetry={() => (recherche ? chercher(recherche) : chargerTous())} />

          {loading || autour?.etape === 'recherche' ? (
            <p className="text-center py-10 text-sm text-gray-500">{tr('Chargement...')}</p>
          ) : accounts.length === 0 ? (
            <div className="py-10 px-6 text-center bg-white dark:bg-gray-800 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700">
              <div className="text-5xl mb-3">{categorie?.emoji || '💼'}</div>
              <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
                {mairieDeMaVille
                  ? tr('Aucune mairie enregistrée pour la sous-préfecture de {ville} pour le moment.', { ville })
                  : autourOk
                    ? tr("Aucun établissement n'a encore indiqué sa position dans un rayon de {km} km autour de vous.", { km: String(autourOk.rayonKm) })
                    : tr('Aucun établissement trouvé pour le moment.')}
              </p>
              <button type="button" onClick={() => navigate('/inscription-pro')} className="min-h-[44px] px-5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm rounded-xl">
                {t('services.propose_btn')}
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {autourOk ? '📍' : '📋'} {tr('{n} établissement(s)', { n: String(accounts.length) })}
              </p>
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {accounts.map(pro => {
                const cat = categorieDuType(pro.type)
                const favori = avecFavoris && !categorie && !!cat && favoriteIds.includes(favoriDe(cat.id))
                const vitrine = GESTION_VITRINE_PATHS[pro.type]
                const site = vitrine && pro.tenant_code ? `/${vitrine}/${pro.tenant_code}` : null
                const prox = badgeDe(pro)
                const lieu = [pro.address, pro.city, pro.country].filter(Boolean).join(', ')
                return (
                  <article key={pro.id} className="bg-white dark:bg-gray-800 rounded-2xl ring-1 ring-gray-200 dark:ring-gray-700 shadow-sm p-3 flex gap-3">
                    <div className="flex-shrink-0 w-[76px] h-[76px] rounded-[14px] overflow-hidden ring-1 ring-gray-100 dark:ring-gray-700">
                      <LogoEtablissement src={pro.photo} name={pro.name} type={pro.type} fontSize={28} radius={14} />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <h2 className="text-[15px] font-extrabold text-gray-900 dark:text-gray-100 leading-snug line-clamp-2 break-words">
                        {favori && '⭐ '}
                        {site
                          ? <button type="button" onClick={() => navigate(site)} className="no-touch-target inline text-left hover:underline">{pro.name || tr('Nom non renseigné')}</button>
                          : (pro.name || tr('Nom non renseigné'))}
                      </h2>
                      {cat && (
                        <span className="self-start text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800 rounded-full px-2 py-0.5 truncate max-w-full">
                          {cat.emoji} {nomDe(cat)}{pro.services?.[0] ? ` · ${pro.services[0]}` : ''}
                        </span>
                      )}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs text-gray-600 dark:text-gray-400 truncate">📍 {lieu || tr('Localisation non renseignée')}</span>
                        {prox && (
                          <span className="flex-shrink-0 text-[10px] font-bold text-white rounded-full px-1.5 py-0.5" style={{ backgroundColor: prox.color }}>
                            {tr(prox.text)}
                          </span>
                        )}
                      </div>
                      <div className="flex gap-1.5 mt-0.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/rendez-vous/${pro.id}`)}
                          className="flex-1 min-h-[38px] px-2 bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-bold rounded-xl transition-colors"
                        >
                          📅 {tr('Prendre rendez-vous')}
                        </button>
                        <BoutonEcrirePro id={pro.id} nom={pro.name} icone className="flex-shrink-0 min-h-[40px] w-11" />
                        {/* Urgences seulement : le serveur n'envoie le numéro que pour elles */}
                        {pro.phone && (
                          <a href={`tel:${pro.phone}`} aria-label={tr('Appeler')} className="flex-shrink-0 min-h-[40px] w-11 flex items-center justify-center bg-green-600 hover:bg-green-700 text-white rounded-xl">
                            📞
                          </a>
                        )}
                        {site && (
                          <button type="button" onClick={() => navigate(site)} aria-label={tr('Voir le site')} className="flex-shrink-0 min-h-[40px] w-11 flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl">
                            🌐
                          </button>
                        )}
                      </div>
                      {userIsAdmin && (
                        <button type="button" onClick={() => navigate(`/espace-pro/${pro.id}`)} className="self-start text-[11px] font-semibold text-amber-700 underline">
                          👁️ {tr('Voir le dashboard (Admin)')}
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
              </div>
            </>
          )}

          {!categorie && !recherche && !autourOk && (
            <button
              type="button"
              onClick={() => navigate('/inscription-pro')}
              className="w-full min-h-[48px] mt-2 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-bold text-sm rounded-xl shadow-sm transition-colors"
            >
              {t('services.propose_btn')}
            </button>
          )}
        </div>
      ) : PageCategorie ? (
        <ServicesIntegreContext.Provider value={true}>
          <Suspense fallback={<p className="text-center py-10 text-sm text-gray-500">{tr('Chargement...')}</p>}>
            <PageCategorie />
          </Suspense>
        </ServicesIntegreContext.Provider>
      ) : null}
    </>
  )
}
