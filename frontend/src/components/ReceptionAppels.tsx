import { useCallback, useEffect, useRef, useState } from 'react'
import { getSocket, disconnectSocket } from '../services/socket'
import CallModal from './CallModal'
import { appelEnCours } from '../utils/appelEnCours'

interface AppelEntrant { id?: string; from: string; callerName: string; offer: RTCSessionDescriptionInit; callType: 'audio' | 'video' }

/**
 * Fait sonner un appel sur n'importe quelle page du site (avant : seulement si
 * la discussion de famille était déjà ouverte — l'appel passait inaperçu).
 */
export function ReceptionAppels({ numeroH, prenom, nomFamille }: { numeroH: string; prenom?: string; nomFamille?: string }) {
  const [appel, setAppel] = useState<AppelEntrant | null>(null)
  // Adresses de connexion arrivées avant l'affichage de l'appel : aucune n'est perdue
  const adresses = useRef<RTCIceCandidateInit[]>([])
  const dernierAppel = useRef('')

  useEffect(() => {
    const socket = getSocket()
    const recevoir = (donnees: AppelEntrant) => {
      // Le même appel, remis après une coupure du réseau
      if (donnees.id && donnees.id === dernierAppel.current) return
      // Déjà en communication : l'autre personne reçoit un refus, l'appel en cours continue
      if (appelEnCours.ouvert) { socket.emit('call-rejected', { to: donnees.from }); return }
      dernierAppel.current = donnees.id || ''
      adresses.current = []
      setAppel(donnees)
      navigator.vibrate?.([400, 200, 400, 200, 400])
    }
    const garder = ({ candidate }: { candidate?: RTCIceCandidateInit }) => {
      if (candidate && !appelEnCours.ouvert) adresses.current.push(candidate)
    }
    socket.on('incoming-call', recevoir)
    socket.on('ice-candidate', garder)
    // Moftal ouvert depuis la notification : on demande l'appel qui sonne encore
    const pret = () => { socket.emit('pret-appels') }
    socket.on('connect', pret)
    if (socket.connected) pret()
    return () => {
      socket.off('incoming-call', recevoir)
      socket.off('ice-candidate', garder)
      socket.off('connect', pret)
      if (!localStorage.getItem('token')) disconnectSocket() // déconnecté : plus rien ne sonne
    }
  }, [numeroH])

  const fermer = useCallback(() => {
    navigator.vibrate?.(0)
    setAppel(null)
    // La notification de cet appel n'a plus de raison de rester
    navigator.serviceWorker?.getRegistration()
      .then(r => r?.getNotifications())
      .then(liste => liste?.forEach(n => { if (n.tag.startsWith('appel-')) n.close() }))
      .catch(() => {})
  }, [])
  if (!appel) return null
  return (
    <CallModal
      socket={getSocket()}
      currentUser={{ numeroH, prenom: prenom || '', nomFamille: nomFamille || '' }}
      incomingCall={appel}
      adressesRecues={adresses.current}
      onClose={fermer}
    />
  )
}
