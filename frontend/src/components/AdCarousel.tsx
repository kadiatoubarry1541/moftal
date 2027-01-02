import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { config } from '../config/api'
import { lienPublicite } from '../utils/destinationsPublicite'

const API_ORIGIN = (config.API_BASE_URL || '').replace(/\/api\/?$/, '') || ''

interface Pub {
  id: string
  image_url?: string | null
  lien?: string | null
  titre?: string | null
  description?: string | null
  bouton_texte?: string | null
}

export function AdCarousel({ fill = false, compact = false }: { fill?: boolean; compact?: boolean }) {
  const { tr } = useTraduction()
  const navigate = useNavigate()
  const [pubs, setPubs] = useState<Pub[]>([])
  const [active, setActive] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    fetch(`${config.API_BASE_URL}/publicites/actives`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.success) setPubs(d.publicites || []) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (pubs.length <= 1) return
    timerRef.current = setInterval(() => {
      setActive(prev => (prev + 1) % pubs.length)
    }, 3000) // 3 secondes par annonce
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [pubs.length])

  const imgUrl = (path: string) => (path.startsWith('http') ? path : `${API_ORIGIN}${path}`)
  const hasImage = (pub: Pub): pub is Pub & { image_url: string } => !!pub.image_url

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation()
    setActive(prev => (prev - 1 + pubs.length) % pubs.length)
  }
  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation()
    setActive(prev => (prev + 1) % pubs.length)
  }

  // Chaque annonce ouvre sa page : le lien choisi, sinon celui deviné d'après son texte.
  const goTo = (pub: Pub) => {
    const lien = lienPublicite(pub)
    if (!lien) return
    if (lien.startsWith('http')) window.open(lien, '_blank', 'noopener,noreferrer')
    else navigate(lien)
  }

  // Pas de publicité active : on n'affiche rien ici — la page d'accueil reste
  // réservée aux annonces déjà publiées. Le CTA "Proposer votre service" vit
  // dans la page Services, sous le bouton de création.
  if (pubs.length === 0) return null

  // Version compacte : pas de marge/padding externes — l'image occupe toute
  // la carte en un seul bloc (jamais partagée en deux zones de couleur), avec
  // les infos (titre, description, bouton) en légende superposée en bas, sur
  // un dégradé qui garde tout lisible. Pensée pour tenir sur la même ligne
  // qu'un autre bouton (ex : à côté de "Favoris" dans un header), avec le
  // même mécanisme de défilement automatique + flèches que sur l'accueil.
  if (compact) {
    return (
      <div className="@container relative w-full h-full rounded-lg overflow-hidden bg-gray-100">
        {pubs.map((pub, i) => (
          <div
            key={pub.id}
            onClick={() => goTo(pub)}
            className="absolute inset-0 transition-opacity duration-300"
            style={{
              opacity: i === active ? 1 : 0,
              // Les cartes sont empilées : seule la carte visible reçoit le clic
              // (sinon c'est toujours la dernière de la pile qui l'attrape).
              pointerEvents: i === active ? 'auto' : 'none',
              cursor: lienPublicite(pub) ? 'pointer' : 'default'
            }}
          >
            {hasImage(pub) && <img src={imgUrl(pub.image_url)} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden" }} className="absolute inset-0 w-full h-full object-cover" />}
            {(pub.titre || pub.description || pub.bouton_texte) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center bg-black/50 px-8 py-1 gap-0.5">
                {pub.titre && <p className="text-white font-extrabold leading-tight w-full break-words drop-shadow text-[11px] @min-[230px]:text-[clamp(12px,4.2cqw,18px)]">{pub.titre}</p>}
                {pub.description && (
                  <p className="hidden @min-[230px]:block text-white/90 leading-tight w-full break-words drop-shadow text-[clamp(10px,3.2cqw,14px)]">{pub.description}</p>
                )}
                {pub.bouton_texte && (
                  <span className="mt-0.5 hidden @min-[230px]:inline-block font-bold text-gray-900 bg-white/90 px-2 py-0.5 rounded-full text-[clamp(10px,3.2cqw,14px)]">{pub.bouton_texte} ›</span>
                )}
              </div>
            )}
          </div>
        ))}
        {pubs.length > 1 && (
          <>
            <button
              type="button"
              aria-label={tr("Publicité précédente")}
              onClick={goPrev}
              className="absolute left-0.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/35 hover:bg-black/50 flex items-center justify-center transition-colors"
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <button
              type="button"
              aria-label={tr("Publicité suivante")}
              onClick={goNext}
              className="absolute right-0.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/35 hover:bg-black/50 flex items-center justify-center transition-colors"
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </>
        )}
      </div>
    )
  }

  return (
    <div className={`max-w-2xl mx-auto px-4 ${fill ? 'p-0' : 'pt-6 pb-4'} w-full${fill ? ' flex-1 flex flex-col' : ''}`}>
      <div
        // Accueil : sur un grand écran, la bannière garde sa forme mais ne dépasse pas
        // 22 % de la hauteur de l'écran, pour que toute la page tienne sans défiler.
        className={`relative rounded-2xl overflow-hidden bg-gray-100${fill ? ' annonce-accueil' : ''}`}
        style={fill ? { containerType: 'inline-size', aspectRatio: '4 / 1', marginLeft: 'auto', marginRight: 'auto' } : { containerType: 'inline-size', aspectRatio: '4 / 1' }}
      >
        {pubs.map((pub, i) => (
          <div
            key={pub.id}
            onClick={() => goTo(pub)}
            className="absolute inset-0 transition-opacity duration-300"
            style={{
              opacity: i === active ? 1 : 0,
              // Les cartes sont empilées : seule la carte visible reçoit le clic
              // (sinon c'est toujours la dernière de la pile qui l'attrape).
              pointerEvents: i === active ? 'auto' : 'none',
              cursor: lienPublicite(pub) ? 'pointer' : 'default'
            }}
          >
            {hasImage(pub) && (
              <img
                src={imgUrl(pub.image_url)}
                alt=""
                onError={(e) => { e.currentTarget.style.visibility = "hidden" }}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            )}
            {(pub.titre || pub.description || pub.bouton_texte) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center bg-black/50 px-11 gap-[0.8cqw]">
                {pub.titre && (
                  <p className={`text-white font-extrabold leading-tight drop-shadow w-full break-words text-[clamp(12px,4.3cqw,34px)]`}>{pub.titre}</p>
                )}
                {pub.description && (
                  <p className={`hidden @min-[310px]:block text-white/90 leading-tight drop-shadow w-full break-words text-[clamp(9.5px,2.8cqw,20px)]`}>{pub.description}</p>
                )}
                {pub.bouton_texte && (
                  <span className={`inline-flex items-center gap-1 px-3 py-[0.6cqw] rounded-full bg-white/90 text-gray-900 font-bold text-[clamp(10px,2.7cqw,18px)]`}>
                    {pub.bouton_texte} →
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
        {pubs.length > 1 && (
          <>
            <button
              type="button"
              aria-label={tr("Publicité précédente")}
              onClick={goPrev}
              className="group absolute left-0 inset-y-0 w-9 flex items-center justify-start pl-0.5"
            >
              <span className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-black/35 group-hover:bg-black/50 flex items-center justify-center transition-colors"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg></span>
            </button>
            <button
              type="button"
              aria-label={tr("Publicité suivante")}
              onClick={goNext}
              className="group absolute right-0 inset-y-0 w-9 flex items-center justify-end pr-0.5"
            >
              <span className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-black/35 group-hover:bg-black/50 flex items-center justify-center transition-colors"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg></span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
