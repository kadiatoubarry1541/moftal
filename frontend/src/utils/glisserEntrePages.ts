import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Les 6 espaces, dans l'ordre des boutons de l'accueil (App.tsx). */
const PAGES: { chemin: string; onglet?: string }[] = [
  { chemin: '/compte' },
  { chemin: '/terre-adam' },
  { chemin: '/famille', onglet: 'amitie' },
  { chemin: '/echange' },
  { chemin: '/services' },
  { chemin: '/famille', onglet: 'solidarite' },
]

/** Place de la page ouverte parmi les 6 espaces (-1 : une autre page, on n'y glisse pas). */
function placeActuelle(chemin: string, onglet?: string | null) {
  // L'arbre complet fait partie de la première place (Famille)
  if (chemin === '/famille' && onglet === 'heritage') return 0
  return PAGES.findIndex(p => p.chemin === chemin && (!p.onglet || p.onglet === onglet))
}

/** Le doigt est sur une chose qui a déjà son propre geste : on ne change pas de page. */
function gesteReserve(cible: EventTarget | null) {
  const actif = document.activeElement
  if (actif && /^(INPUT|TEXTAREA|SELECT)$/.test(actif.tagName)) return true // en train d'écrire
  for (let el = cible instanceof Element ? cible : null; el && el !== document.body; el = el.parentElement) {
    if (el.matches('input, textarea, select, video, audio, iframe, canvas, [contenteditable="true"], [role="dialog"]')) return true
    const style = getComputedStyle(el)
    // Fenêtre ouverte par-dessus la page, bouton flottant
    if (style.position === 'fixed') return true
    // Rangée ou arbre qui défile lui-même de côté
    if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) return true
  }
  return false
}

/**
 * Glisser le doigt de côté passe d'un espace à l'autre : vers la gauche, l'espace
 * suivant ; vers la droite, le précédent. Après le dernier, on revient au premier.
 */
export function useGlisserEntrePages(actif: boolean) {
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const onglet = (state as { tab?: string } | null)?.tab || new URLSearchParams(search).get('tab')
  const place = actif ? placeActuelle(pathname, onglet) : -1

  useEffect(() => {
    if (place < 0) return
    let depart: { x: number; y: number; t: number } | null = null
    const debut = (e: TouchEvent) => {
      depart = null
      if (e.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1.05) return
      const { clientX: x, clientY: y } = e.touches[0]
      // Bord de l'écran : réservé au geste « retour » du téléphone
      if (x < 24 || x > window.innerWidth - 24 || gesteReserve(e.target)) return
      depart = { x, y, t: Date.now() }
    }
    const fin = (e: TouchEvent) => {
      const d = depart
      depart = null
      if (!d || e.touches.length > 0) return
      const dx = e.changedTouches[0].clientX - d.x
      const dy = e.changedTouches[0].clientY - d.y
      // Un vrai geste de côté, vif : jamais quand on fait défiler la page
      if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy) || Date.now() - d.t > 800) return
      const p = PAGES[(place + (dx < 0 ? 1 : -1) + PAGES.length) % PAGES.length]
      navigate(p.chemin, p.onglet ? { state: { tab: p.onglet } } : undefined)
      window.scrollTo(0, 0)
    }
    const annuler = () => { depart = null }
    document.addEventListener('touchstart', debut, { passive: true })
    document.addEventListener('touchend', fin, { passive: true })
    document.addEventListener('touchcancel', annuler, { passive: true })
    return () => {
      document.removeEventListener('touchstart', debut)
      document.removeEventListener('touchend', fin)
      document.removeEventListener('touchcancel', annuler)
    }
  }, [place, navigate])
}
