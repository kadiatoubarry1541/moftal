import { useCallback, useEffect, useRef, useState } from 'react'
import { getSocket, disconnectSocket } from '../services/socket'
import CallModal from './CallModal'
import { appelEnCours } from '../utils/appelEnCours'

interface AppelEntrant { from: string; callerName: string; offer: RTCSessionDescriptionInit; callType: 'audio' | 'video' }

/**
 * Fait sonner un appel sur n'importe quelle page du site (avant : seulement si
 * la discussion de famille était déjà ouverte — l'appel passait inaperçu).
 */
export function ReceptionAppels({ numeroH, prenom, nomFamille }: { numeroH: string; prenom?: string; nomFamille?: string }) {
  const [appel, setAppel] = useState<AppelEntrant | null>(null)
  // Adresses de connexion arrivées avant l'affichage de l'appel : aucune n'est perdue
  const adresses = useRef<RTCIceCandidateInit[]>([])

  useEffect(() => {
    const socket = getSocket()
    const recevoir = (donnees: AppelEntrant) => {
      // Déjà en communication : l'autre personne reçoit un refus, l'appel en cours continue
      if (appelEnCours.ouvert) { socket.emit('call-rejected', { to: donnees.from }); return }
      adresses.current = []
      setAppel(donnees)
      navigator.vibrate?.([400, 200, 400, 200, 400])
    }
    const garder = ({ candidate }: { candidate?: RTCIceCandidateInit }) => {
      if (candidate && !appelEnCours.ouvert) adresses.current.push(candidate)
    }
    socket.on('incoming-call', recevoir)
    socket.on('ice-candidate', garder)
    return () => {
      socket.off('incoming-call', recevoir)
      socket.off('ice-candidate', garder)
      if (!localStorage.getItem('token')) disconnectSocket() // déconnecté : plus rien ne sonne
    }
  }, [numeroH])

  const fermer = useCallback(() => { navigator.vibrate?.(0); setAppel(null) }, [])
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
