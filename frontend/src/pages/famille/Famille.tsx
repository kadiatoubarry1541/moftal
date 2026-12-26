import { useTraduction } from "../../i18n/traduction";
import { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { isAdmin } from '../../utils/auth'
import { AdCarousel } from '../../components/AdCarousel'
import { useI18n } from '../../i18n/useI18n'
import HeritageTab from './Arbre'
import type { MesAmoursHandle } from './MesAmours'
import type { UserData } from '../../utils/auth'
import Pastille from '../../components/Pastille'
import { useNouveautes, useMarquerVu } from '../../utils/nouveautes'

const AmitieTab     = lazy(() => import('./MesAmours'))
const SolidariteTab = lazy(() => import('../Solidarite'))

// Récit et Ma tribu sont maintenant dans Terre ADAM, après le Monde.
type TabId = 'heritage' | 'amitie' | 'solidarite'

const MENU_ITEMS: { id: TabId; emoji: string; labelKey: string }[] = [
  { id: 'heritage',   emoji: '🌳', labelKey: 'famille.menu.heritage'   },
  { id: 'amitie',     emoji: '💞', labelKey: 'famille.menu.amitie'     },
  { id: 'solidarite', emoji: '🤝', labelKey: 'famille.menu.solidarite' },
]

const VALID_TAB_IDS = MENU_ITEMS.map(m => m.id)

export default function Famille() {
  const { tr } = useTraduction()
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  // Onglet demandé par la navigation (state) ou par le lien (?tab=heritage — publicités).
  const initialTab = (location.state as { tab?: string } | null)?.tab
    || new URLSearchParams(location.search).get('tab') || undefined
  // Toujours lu dans l'adresse : on passe d'un onglet à l'autre sans quitter la page
  const activeTab: TabId | null = VALID_TAB_IDS.includes(initialTab as TabId) ? (initialTab as TabId) : null
  const [user, setUser]           = useState<UserData | null>(null)
  const contentRef                = useRef<HTMLDivElement>(null)
  const amitieRef                 = useRef<MesAmoursHandle>(null)

  useEffect(() => {
    const sessionData = JSON.parse(localStorage.getItem('session_user') || '{}')
    const u = sessionData.userData || sessionData
    if (u?.numeroH) setUser(u)
  }, [])

  const handleSelect = (tab: TabId) => {
    navigate('/famille', { replace: true, state: { tab } })
    window.scrollTo({ top: 0, behavior: 'smooth' })
    contentRef.current?.scrollTo({ top: 0 })
  }

  // La mairie (mariages) est accessible depuis l'en-tête de l'onglet Famille (arbre) —
  // même logique que dans Moi.tsx (qui enveloppe /famille/moi/arbre).
  const goToMairie = () => {
    const session = JSON.parse(localStorage.getItem('session_user') || '{}')
    const u = session.userData || session
    const ville = u?.lieuResidence2 || u?.lieuResidence3 || u?.ville || ''
    const params = new URLSearchParams()
    if (ville) params.set('ville', ville)
    navigate(`/mairie${params.toString() ? `?${params}` : ''}`, { state: { depuis: 'famille' } })
  }

  const current = MENU_ITEMS.find(m => m.id === activeTab)
  const nouveautes = useNouveautes()
  useMarquerVu('amitie', activeTab === 'amitie')

  return (
    <div className="min-h-screen bg-gray-50">

      {/* ── Header (style Espace Gestion) ── */}
      <header style={{ background: '#0f172a', position: 'sticky', top: 0, zIndex: 40, borderBottom: '2px solid #1e293b', boxShadow: '0 2px 12px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 8px', padding: '0 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              // Depuis Famille, Amitié, Récit, Solidarité ou les catégories :
              // toujours retour direct à la page d'accueil.
              onClick={() => navigate('/compte')}
              aria-label={tr("Retour à l'accueil")}
              style={{ background: 'none', color: 'white', border: 'none', padding: 0, cursor: 'pointer', fontSize: 34, fontWeight: 700, lineHeight: 1, opacity: 1 }}
            >
              ‹
            </button>
            {activeTab && current ? (
              <h1 style={{ color: 'white', fontWeight: 800, fontSize: 19, letterSpacing: '-0.2px', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                {current.id === 'heritage'
                  ? <span style={{ background: 'white', borderRadius: 10, padding: 3, display: 'inline-flex' }}><img src="/icones/famille-arbre.svg" alt="" width={30} height={32} style={{ height: 32, width: 'auto' }} /></span>
                  : current.id === 'amitie'
                    ? <span aria-hidden="true" style={{ fontSize: 26, lineHeight: 1 }}>💞</span>
                    : <img src={`/icones/${current.id}.svg`} alt="" width={30} height={30} style={{ height: 30, width: 30, objectFit: 'contain' }} />}
                {t(current.labelKey)}
              </h1>
            ) : (
              <h1 style={{ color: 'white', fontWeight: 800, fontSize: 19, letterSpacing: '-0.2px', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ background: 'white', borderRadius: 10, padding: 3, display: 'inline-flex' }}><img src="/icones/famille-arbre.svg" alt="" width={30} height={32} style={{ height: 32, width: 'auto' }} /></span>
                {t('nav.famille')}
              </h1>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {/* Page de l'arbre complet : Caisse et Mairie en haut
                (Noyau, Galerie, Inspir et Récit sont sur l'accueil) */}
            {activeTab === 'heritage' && (
              <button
                type="button"
                onClick={() => navigate('/probleme')}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-green-600 hover:bg-green-500 text-white text-xs font-bold rounded-lg transition-colors flex-shrink-0"
              >
                {tr("💰 Caisse")}
              </button>
            )}
            {activeTab === 'heritage' && (
              <button
                type="button"
                onClick={goToMairie}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white text-xs font-medium rounded-lg transition-colors flex-shrink-0"
              >
                🏛️ {t('heritage.tab_mairie')}
              </button>
            )}
            {activeTab === 'amitie' && (
              <>
                <button
                  type="button"
                  onClick={() => amitieRef.current?.openAddFriend()}
                  aria-label={t('amitie.search_aria')}
                  className="w-9 h-9 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors text-base flex-shrink-0"
                >
                  🔍
                </button>
              </>
            )}
            {user && isAdmin(user) && (
              <Link
                to="/famille/admin"
                className="flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-white transition flex-shrink-0"
              >
                👑 {t('famille.admin')}
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* ── Contenu ── */}
      <div ref={contentRef}>
        {activeTab === null ? (
          <div className="grid grid-cols-2 gap-3 p-4 max-w-2xl lg:max-w-5xl mx-auto">
            {MENU_ITEMS.map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`relative flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-6 hover:bg-gray-50 active:bg-gray-100 transition-colors shadow-sm${item.id === 'heritage' ? ' col-span-2' : ''}`}
              >
                <Pastille className="absolute top-2 right-2" n={item.id === 'heritage' ? nouveautes.galerie : item.id === 'amitie' ? nouveautes.amitie : 0} />
                {item.id === 'heritage'
                  ? <img src="/icones/famille-arbre.svg" alt="" width={46} height={48} className="h-12 w-auto max-w-full -my-[9px]" />
                  : item.id === 'amitie'
                    ? <span aria-hidden="true" className="h-9 w-9 flex items-center justify-center text-[30px] leading-none">💞</span>
                    : <img src={`/icones/${item.id}.svg`} alt="" width={36} height={36} className="h-9 w-9 object-contain" />}
                <span className="text-sm font-bold text-gray-900 text-center">{t(item.labelKey)}</span>
              </button>
            ))}
          </div>
        ) : null}
        {activeTab === null ? (
          <AdCarousel />
        ) : (
          <Suspense fallback={
            <div className="flex items-center justify-center py-20">
              <div className="h-9 w-9 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
          }>
            {activeTab === 'heritage'   && <HeritageTab />}
            {activeTab === 'amitie'     && <AmitieTab embedded ref={amitieRef} />}
            {activeTab === 'solidarite' && <SolidariteTab embedded />}
          </Suspense>
        )}
      </div>

    </div>
  )
}
