import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type { Socket } from 'socket.io-client'
import { relayerVoix } from '../utils/voixRelais'
import { appelEnCours } from '../utils/appelEnCours'

interface CallModalProps {
  socket: Socket
  currentUser: { numeroH: string; prenom: string; nomFamille: string }
  // Appel sortant
  outgoingCall?: { to: string; toName: string; callType: 'audio' | 'video'; conversationPro?: string } | null
  // Appel entrant
  incomingCall?: { from: string; callerName: string; offer: RTCSessionDescriptionInit; callType: 'audio' | 'video' } | null
  // Adresses de connexion déjà reçues avant l'ouverture de cette fenêtre
  adressesRecues?: RTCIceCandidateInit[]
  onClose: () => void
}

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
]

/** Avec le serveur relais, s'il est réglé (sans réponse en 2 secondes : on continue sans). */
async function serveursAppel(socket: Socket): Promise<RTCIceServer[]> {
  try {
    return [...ICE_SERVERS, ...(await socket.timeout(2000).emitWithAck('serveurs-appel') as RTCIceServer[])]
  } catch {
    return ICE_SERVERS
  }
}

// Sans connexion directe après ce délai (appel décroché), la voix passe par Moftal
const DELAI_SECOURS_MS = 9000

type CallState = 'calling' | 'receiving' | 'connected' | 'ended'

export default function CallModal({ socket, currentUser, outgoingCall, incomingCall, adressesRecues, onClose }: CallModalProps) {
  const { tr } = useTraduction()
  const [callState, setCallState] = useState<CallState>(outgoingCall ? 'calling' : 'receiving')
  const [enCommunication, setEnCommunication] = useState(false) // a décroché, connexion en cours
  const [isMuted, setIsMuted] = useState(false)
  const [isVideoOff, setIsVideoOff] = useState(false)
  const [duration, setDuration] = useState(0)
  const [callType] = useState<'audio' | 'video'>(
    outgoingCall?.callType || incomingCall?.callType || 'audio'
  )

  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const remoteAudioRef = useRef<HTMLAudioElement>(null)
  const remoteStreamRef = useRef<MediaStream | null>(null)
  // Adresses de connexion reçues avant de décrocher : gardées, puis utilisées
  const iceEnAttenteRef = useRef<RTCIceCandidateInit[]>([...(adressesRecues || [])])
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const durationRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [parMoftal, setParMoftal] = useState(false) // voix relayée par le serveur
  const arreterRelaisRef = useRef<(() => void) | null>(null)
  const secoursRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remoteNameRef = useRef(outgoingCall?.toName || incomingCall?.callerName || 'Correspondant')

  const arreterSecours = useCallback(() => {
    if (secoursRef.current) clearTimeout(secoursRef.current)
    arreterRelaisRef.current?.()
    arreterRelaisRef.current = null
  }, [])

  const endCall = useCallback((notify = true) => {
    if (durationRef.current) clearInterval(durationRef.current)
    arreterSecours()

    if (notify) {
      const targetId = outgoingCall?.to || incomingCall?.from
      if (targetId) socket.emit('call-end', { to: targetId })
    }

    localStreamRef.current?.getTracks().forEach(t => t.stop())
    pcRef.current?.close()
    pcRef.current = null
    localStreamRef.current = null
    setCallState('ended')
    setTimeout(onClose, 1000)
  }, [socket, outgoingCall, incomingCall, onClose, arreterSecours])

  const communicationEtablie = useCallback(() => {
    setCallState('connected')
    if (durationRef.current) clearInterval(durationRef.current)
    durationRef.current = setInterval(() => setDuration(d => d + 1), 1000)
  }, [])

  // Les deux téléphones ne se joignent pas directement : la voix passe par Moftal.
  // `prevenir` : l'autre téléphone passe en secours au même moment.
  const passerParMoftal = useCallback((prevenir: boolean) => {
    const to = outgoingCall?.to || incomingCall?.from
    const micro = localStreamRef.current
    if (!to || !micro || arreterRelaisRef.current) return
    if (secoursRef.current) clearTimeout(secoursRef.current)
    if (pcRef.current) { pcRef.current.onconnectionstatechange = null; pcRef.current.close(); pcRef.current = null }
    micro.getVideoTracks().forEach(t => t.stop())
    try {
      arreterRelaisRef.current = relayerVoix(socket, to, micro)
    } catch { endCall(true); return }
    if (prevenir) socket.emit('voix-relais', { to })
    setParMoftal(true)
    communicationEtablie()
  }, [socket, outgoingCall, incomingCall, endCall, communicationEtablie])

  const lancerSecours = useCallback(() => {
    if (secoursRef.current) clearTimeout(secoursRef.current)
    secoursRef.current = setTimeout(() => {
      if (pcRef.current && pcRef.current.connectionState !== 'connected') passerParMoftal(true)
    }, DELAI_SECOURS_MS)
  }, [passerParMoftal])

  // Rattache le son et l'image aux éléments de la page : ils n'y sont pas encore
  // quand le micro / la caméra démarre, d'où l'appel à chaque changement d'état.
  const rattacherFlux = useCallback(() => {
    const poser = (el: HTMLMediaElement | null, flux: MediaStream | null) => {
      if (el && flux && el.srcObject !== flux) el.srcObject = flux
    }
    poser(localVideoRef.current, localStreamRef.current)
    poser(remoteVideoRef.current, remoteStreamRef.current)
    poser(remoteAudioRef.current, remoteStreamRef.current)
  }, [])
  useEffect(rattacherFlux, [callState, rattacherFlux])

  // À appeler une fois la description de l'autre personne enregistrée
  const viderIceEnAttente = useCallback(async () => {
    const attente = iceEnAttenteRef.current
    iceEnAttenteRef.current = []
    for (const c of attente) await pcRef.current?.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
  }, [])

  // Crée RTCPeerConnection et récupère le stream local
  const setupPeerConnection = useCallback(async (isCallerSide: boolean) => {
    const pc = new RTCPeerConnection({ iceServers: await serveursAppel(socket) })
    pcRef.current = pc

    // Stream local
    const constraints = callType === 'video'
      ? { audio: true, video: { width: 640, height: 480 } }
      : { audio: true, video: false }

    const stream = await navigator.mediaDevices.getUserMedia(constraints)
    localStreamRef.current = stream
    rattacherFlux()
    stream.getTracks().forEach(track => pc.addTrack(track, stream))

    // Stream distant
    pc.ontrack = (e) => {
      remoteStreamRef.current = e.streams[0]
      rattacherFlux()
    }

    // ICE candidates
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        const to = isCallerSide ? outgoingCall!.to : incomingCall!.from
        socket.emit('ice-candidate', { to, candidate: e.candidate })
      }
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        if (secoursRef.current) clearTimeout(secoursRef.current)
        communicationEtablie()
      }
      // « disconnected » = coupure passagère du réseau : l'appel reprend souvent seul
      if (pc.connectionState === 'failed') {
        passerParMoftal(true)
      }
    }

    return pc
  }, [callType, socket, outgoingCall, incomingCall, passerParMoftal, communicationEtablie, rattacherFlux])

  // ── Appel sortant ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!outgoingCall) return
    let cancelled = false;

    (async () => {
      try {
        const pc = await setupPeerConnection(true)
        if (cancelled) return
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        socket.emit('call-offer', {
          to: outgoingCall.to,
          offer,
          callType,
          conversationPro: outgoingCall.conversationPro,
          callerName: `${currentUser.prenom} ${currentUser.nomFamille}`
        })
      } catch {
        if (!cancelled) endCall(false)
      }
    })()

    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Appel entrant : répondre ───────────────────────────────────────────────
  const answerCall = useCallback(async () => {
    if (!incomingCall) return
    setEnCommunication(true)
    setCallState('calling')
    try {
      const pc = await setupPeerConnection(false)
      await pc.setRemoteDescription(new RTCSessionDescription(incomingCall.offer))
      await viderIceEnAttente()
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      socket.emit('call-answer', { to: incomingCall.from, answer })
      lancerSecours()
    } catch {
      endCall(true) // micro refusé… : l'autre personne ne sonne pas dans le vide
    }
  }, [incomingCall, setupPeerConnection, socket, endCall, viderIceEnAttente, lancerSecours])

  // ── Refuser l'appel entrant ────────────────────────────────────────────────
  const rejectCall = useCallback(() => {
    if (incomingCall) socket.emit('call-rejected', { to: incomingCall.from })
    onClose()
  }, [socket, incomingCall, onClose])

  // ── Écoute des événements socket ──────────────────────────────────────────
  useEffect(() => {
    const handleAnswer = async ({ answer }: { answer: RTCSessionDescriptionInit }) => {
      if (pcRef.current) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer))
        await viderIceEnAttente()
        lancerSecours()
      }
    }

    const handleIce = async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
      if (!candidate) return
      if (pcRef.current?.remoteDescription) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {})
      } else {
        iceEnAttenteRef.current.push(candidate)
      }
    }

    const handleEnd = () => endCall(false)
    const handleRelais = () => passerParMoftal(false)
    const handleRejected = () => endCall(false)

    socket.on('call-answered', handleAnswer)
    socket.on('ice-candidate', handleIce)
    socket.on('call-ended', handleEnd)
    socket.on('voix-relais', handleRelais)
    socket.on('call-rejected', handleRejected)

    return () => {
      socket.off('call-answered', handleAnswer)
      socket.off('ice-candidate', handleIce)
      socket.off('call-ended', handleEnd)
      socket.off('voix-relais', handleRelais)
      socket.off('call-rejected', handleRejected)
    }
  }, [socket, endCall, viderIceEnAttente, lancerSecours, passerParMoftal])

  // Personne ne décroche : l'appel s'arrête seul après une minute (le temps d'ouvrir
  // Moftal depuis la notification)
  useEffect(() => {
    if (callState === 'connected' || callState === 'ended') return
    const id = setTimeout(() => endCall(true), 60000)
    return () => clearTimeout(id)
  }, [callState, endCall])

  // Nettoyage à la fermeture
  useEffect(() => {
    appelEnCours.ouvert = true
    return () => {
      appelEnCours.ouvert = false
      if (durationRef.current) clearInterval(durationRef.current)
      arreterSecours()
      localStreamRef.current?.getTracks().forEach(t => t.stop())
      pcRef.current?.close()
    }
  }, [arreterSecours])

  const toggleMute = () => {
    const audio = localStreamRef.current?.getAudioTracks()[0]
    if (audio) { audio.enabled = !audio.enabled; setIsMuted(!isMuted) }
  }

  const toggleVideo = () => {
    const video = localStreamRef.current?.getVideoTracks()[0]
    if (video) { video.enabled = !video.enabled; setIsVideoOff(!isVideoOff) }
  }

  const formatDuration = (s: number) => {
    const m = Math.floor(s / 60).toString().padStart(2, '0')
    const sec = (s % 60).toString().padStart(2, '0')
    return `${m}:${sec}`
  }

  const remoteName = remoteNameRef.current

  // ── UI ─────────────────────────────────────────────────────────────────────
  // Directement dans la page et devant tout : une autre fenêtre (installation de
  // l'application…) ne doit jamais empêcher de décrocher ou de raccrocher
  return createPortal(
    <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/80">
      <div className="bg-gray-900 rounded-3xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden">

        {/* Header */}
        <div className="bg-gradient-to-b from-gray-800 to-gray-900 px-6 pt-8 pb-4 text-center">
          <div className="w-20 h-20 rounded-full bg-green-600 flex items-center justify-center text-4xl mx-auto mb-3">
            {callType === 'video' ? '📹' : '📞'}
          </div>
          <p className="text-white text-xl font-bold">{remoteName}</p>
          <p className="text-gray-400 text-sm mt-1">
            {callState === 'calling' && (enCommunication ? tr("Connexion...") : tr("Appel en cours..."))}
            {callState === 'receiving' && tr('Appel entrant')}
            {callState === 'connected' && formatDuration(duration)}
            {callState === 'ended' && trHors('Appel terminé')}
          </p>
          {parMoftal && callType === 'video' && callState === 'connected' && (
            <p className="text-amber-300 text-sm mt-2">{tr("Le réseau ne permet pas la vidéo : vous continuez avec la voix.")}</p>
          )}
        </div>

        {/* Son de l'autre personne (appel audio ; en vidéo, il est dans la vidéo) */}
        {callType === 'audio' && <audio ref={remoteAudioRef} autoPlay />}

        {/* Vidéo (si appel vidéo) */}
        {callType === 'video' && callState === 'connected' && !parMoftal && (
          <div className="relative bg-black" style={{ height: '200px' }}>
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
            <video ref={localVideoRef} autoPlay playsInline muted
              className="absolute bottom-2 right-2 w-24 h-16 object-cover rounded-xl border-2 border-white/30" />
          </div>
        )}
        {callType === 'video' && callState !== 'connected' && (
          <div className="bg-black" style={{ height: '60px' }} />
        )}

        {/* Contrôles */}
        <div className="px-6 py-6">
          {callState === 'receiving' ? (
            // Boutons répondre / refuser
            <div className="flex flex-wrap justify-around">
              <button aria-label={tr("Refuser l'appel")} onClick={rejectCall}
                className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl shadow-lg transition-transform active:scale-90">
                📵
              </button>
              <button aria-label={tr("Décrocher")} onClick={answerCall}
                className="w-16 h-16 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center text-2xl shadow-lg transition-transform active:scale-90">
                📞
              </button>
            </div>
          ) : (
            // Contrôles pendant l'appel
            <div className="flex flex-wrap justify-around items-center">
              <button aria-label={isMuted ? tr("Remettre le micro") : tr("Couper le micro")} onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center text-xl transition-all ${isMuted ? 'bg-red-500' : 'bg-gray-700 hover:bg-gray-600'}`}>
                {isMuted ? '🔇' : '🎤'}
              </button>

              {callType === 'video' && !parMoftal && (
                <button aria-label={isVideoOff ? tr("Remettre la caméra") : tr("Couper la caméra")} onClick={toggleVideo}
                  className={`w-12 h-12 rounded-full flex items-center justify-center text-xl transition-all ${isVideoOff ? 'bg-red-500' : 'bg-gray-700 hover:bg-gray-600'}`}>
                  {isVideoOff ? '📷' : '📹'}
                </button>
              )}

              <button aria-label={tr("Raccrocher")} onClick={() => endCall(true)}
                className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl shadow-lg transition-transform active:scale-90">
                📵
              </button>
            </div>
          )}
        </div>

      </div>
    </div>,
    document.body
  )
}
