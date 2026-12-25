import { io, Socket } from 'socket.io-client'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

let socket: Socket | null = null
let proprietaire = '' // personne connectée avec ce socket

/** NuméroH écrit dans le jeton de session (jamais utilisé comme preuve : le serveur vérifie). */
function numeroHDuJeton(): string {
  try {
    const corps = (localStorage.getItem('token') || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(corps)).numeroH || ''
  } catch { return '' }
}

export function getSocket(): Socket {
  // Un autre compte s'est connecté sur ce téléphone : jamais la connexion du
  // précédent (il en recevait les messages et les appels)
  const moi = numeroHDuJeton()
  if (socket && moi !== proprietaire) disconnectSocket()
  if (!socket) {
    proprietaire = moi
    socket = io(API_BASE, {
      // Lu à chaque connexion : le jeton est renouvelé régulièrement
      auth: (envoyer) => envoyer({ token: localStorage.getItem('token') }),
      transports: ['websocket', 'polling'],
      // Réseau coupé : on réessaie tant que le site est ouvert (avant : abandon après 5 essais)
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30000,
    })
  }
  return socket
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect()
    socket = null
  }
}

export function refreshSocketAuth() {
  if (socket) {
    socket.disconnect()
    socket = null
  }
  return getSocket()
}
