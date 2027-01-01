import { trHors, localeDate } from "../i18n/traduction";
import AvatarPersonne, { NomPersonne } from './AvatarPersonne'
import { legendeMedia } from '../utils/ecrire'
import { useTraduction } from "../i18n/traduction";
import { voirDernierMessage } from "../utils/dernierMessage";
import { useState, useEffect, useRef, useCallback } from 'react'
import { getSocket } from '../services/socket'
import { useI18n } from '../i18n/useI18n'
import CallModal from './CallModal'
import { useConversationLue } from '../utils/messagesNonLus'
import MicroVocal from './MicroVocal'
import LecteurVocal from './LecteurVocal'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

interface FamilyMessage {
  id: string
  numeroH: string
  authorName?: string
  content?: string
  messageType?: 'text' | 'image' | 'video' | 'audio'
  mediaUrl?: string
  category?: string
  created_at?: string
  createdAt?: string
}

interface Partner {
  numeroH: string
  prenom: string
  nomFamille: string
}

interface Props {
  myNumeroH: string
  prenom: string
  nomFamille: string
}

const FAMILLE_CATEGORIES = [
  { id: 'information', label: 'Information', icon: '📰', color: 'blue' },
  { id: 'rencontre',   label: 'Rencontre',   icon: '🤝', color: 'teal' },
  { id: 'deces',       label: 'Décès',       icon: '🕯️', color: 'stone' },
  { id: 'mariage',     label: 'Mariage',     icon: '💒', color: 'pink' },
  { id: 'bapteme',     label: 'Baptême',     icon: '⛪', color: 'purple' },
  { id: 'naissance',   label: 'Naissance',   icon: '👶', color: 'yellow' },
  { id: 'solidarite',  label: 'Solidarité / Entraide', icon: '🤲', color: 'green' },
  { id: 'fete',        label: 'Fête / Événement', icon: '🎉', color: 'amber' },
  { id: 'annonce',     label: 'Annonce',     icon: '📢', color: 'orange' },
  { id: 'opportunite', label: 'Opportunité', icon: '🌟', color: 'amber' },
  { id: 'urgence',     label: 'Urgence',     icon: '🚨', color: 'red' },
  { id: 'reunion',     label: 'Réunion',     icon: '👥', color: 'indigo' },
] as const

const FAMILLE_COLORS: Record<string, { header: string }> = {
  red:    { header: 'bg-red-600' },
  orange: { header: 'bg-orange-500' },
  blue:   { header: 'bg-blue-600' },
  stone:  { header: 'bg-stone-600' },
  pink:   { header: 'bg-pink-500' },
  purple: { header: 'bg-purple-600' },
  yellow: { header: 'bg-yellow-500' },
  green:  { header: 'bg-green-600' },
  amber:  { header: 'bg-amber-500' },
  teal:   { header: 'bg-teal-600' },
  indigo: { header: 'bg-indigo-600' },
}

const toMediaUrl = (url: string) => (/^(https?:|data:|blob:)/.test(url) ? url : `${API_BASE}${url.startsWith('/') ? url : '/' + url}`)

export function FamilyGroupChat({ myNumeroH, prenom, nomFamille }: Props) {
  const { tr } = useTraduction()
  const { t } = useI18n()

  const [familyMessages, setFamilyMessages] = useState<FamilyMessage[]>([])
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  useConversationLue('family:', familyMessages.length)
  const [newMessage, setNewMessage] = useState('')
  const [newMessageCategory, setNewMessageCategory] = useState('information')
  const [showCategoryGrid, setShowCategoryGrid] = useState(false)
  const [feedFilter, setFeedFilter] = useState<string>('all')
  const [isSending, setIsSending] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [partner, setPartner] = useState<Partner | null>(null)
  const [outgoingCall, setOutgoingCall] = useState<{ to: string; toName: string; callType: 'audio' | 'video' } | null>(null)
  const [showCall, setShowCall] = useState(false)
  // Groupes : sa famille, et celle de son conjoint (ouverte après un an de couple)
  const [groupes, setGroupes] = useState<{ conjoint: string | null; titre: string; ouvert: boolean; joursRestants?: number }[]>([])
  const [groupeConjoint, setGroupeConjoint] = useState<string | null>(null)
  const groupeRef = useRef<string | null>(null)
  groupeRef.current = groupeConjoint
  const suffixeGroupe = (c: string | null) => (c ? `?conjoint=${encodeURIComponent(c)}` : '')

  const scrollToBottom = () => {
    voirDernierMessage(messagesEndRef.current)
  }

  const loadFamilyMessages = async (conjoint: string | null = groupeRef.current) => {
    try {
      setLoadingMessages(true)
      const token = localStorage.getItem('token')
      const response = await fetch(`${API_BASE}/api/family-tree/messages${suffixeGroupe(conjoint)}`, {
        headers: { Authorization: token ? `Bearer ${token}` : '', 'Content-Type': 'application/json' }
      })
      const data = await response.json()
      if (conjoint !== groupeRef.current) return // un autre groupe a été choisi entre-temps
      if (response.ok && data.success) {
        const messages: FamilyMessage[] = (data.messages || []).slice().reverse()
        setPhotos(data.photos || {})
        setFamilyMessages(messages)
        setTimeout(scrollToBottom, 150)
      } else {
        setFamilyMessages([])
        console.error('Erreur chargement messages familiaux:', data.message || data.error)
      }
    } catch (error) {
      console.error('Erreur chargement messages familiaux:', error)
    } finally {
      setLoadingMessages(false)
    }
  }

  const loadPartner = async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/couple/my-partner`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      if (data?.success && data.partner) setPartner(data.partner)
    } catch {
      // non bloquant
    }
  }

  const loadGroupes = async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${API_BASE}/api/family-tree/mes-groupes`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      if (data?.success) setGroupes(data.groupes || [])
    } catch { /* non bloquant : « Ma famille » reste disponible */ }
  }

  const choisirGroupe = (conjoint: string | null) => {
    groupeRef.current = conjoint
    setGroupeConjoint(conjoint)
    setFamilyMessages([])
    void loadFamilyMessages(conjoint)
  }

  useEffect(() => {
    loadFamilyMessages()
    loadPartner()
    loadGroupes()
    // Pas de disconnectSocket() ici : le socket est partagé par toute l'app.
    // Les écouteurs de ce composant sont retirés (socket.off) par leur propre effet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sendFamilyMessage = async () => {
    if (!newMessage.trim() || isSending) return
    try {
      setIsSending(true)
      const token = localStorage.getItem('token')
      const response = await fetch(`${API_BASE}/api/family-tree/messages`, {
        method: 'POST',
        headers: { Authorization: token ? `Bearer ${token}` : '', 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newMessage.trim(), messageType: 'text', category: newMessageCategory, ...(groupeConjoint ? { conjoint: groupeConjoint } : {}) })
      })
      const data = await response.json()
      if (response.ok && data.success && data.message) {
        setFamilyMessages((prev) => {
          if (prev.find(m => m.id === data.message.id)) return prev
          return [...prev, data.message]
        })
        setNewMessage('')
        setTimeout(scrollToBottom, 100)
      } else {
        alert(trHors(data.message || "Erreur lors de l'envoi du message"))
      }
    } catch (error) {
      console.error('Erreur envoi message familial:', error)
      alert(error instanceof Error ? error.message : trHors("Erreur lors de l'envoi du message"))
    } finally {
      setIsSending(false)
    }
  }

  const checkMediaDuration = (file: File): Promise<boolean> => {
    return new Promise((resolve) => {
      const isVideo = file.type.startsWith('video/')
      const isAudio = file.type.startsWith('audio/')
      if (!isVideo && !isAudio) { resolve(true); return }
      const el = isVideo ? document.createElement('video') : document.createElement('audio')
      const url = URL.createObjectURL(file)
      el.src = url
      el.onloadedmetadata = () => {
        URL.revokeObjectURL(url)
        // Un vocal enregistré sur Android (webm) n'annonce pas sa durée (Infinity) :
        // le micro l'a déjà limité à 30 s, on l'accepte. Petite marge pour l'envoi automatique à 30 s.
        if (Number.isFinite(el.duration) && el.duration > 31) {
          alert(trHors("⏱️ Durée maximale : 30 secondes.\nVotre fichier dure {n}s.", { n: Math.round(el.duration) }))
          resolve(false)
        } else {
          resolve(true)
        }
      }
      el.onerror = () => { URL.revokeObjectURL(url); resolve(true) }
    })
  }

  const sendFamilyMediaMessage = useCallback(async (file: File) => {
    const token = localStorage.getItem('token')
    if (!token) return
    const ok = await checkMediaDuration(file)
    if (!ok) return
    setIsSending(true)
    try {
      const formData = new FormData()
      formData.append('media', file)
      formData.append('category', newMessageCategory)
      if (groupeRef.current) formData.append('conjoint', groupeRef.current)
      const res = await fetch(`${API_BASE}/api/family-tree/messages/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const data = await res.json()
      if (res.ok && data.success && data.message) {
        setFamilyMessages(prev => {
          if (prev.find(m => m.id === data.message.id)) return prev
          return [...prev, data.message]
        })
        setTimeout(scrollToBottom, 100)
      } else {
        alert(trHors(data.message || 'Erreur envoi média'))
      }
    } catch {
      alert(tr("Erreur de connexion au serveur"))
    } finally {
      setIsSending(false)
    }
  }, [newMessageCategory, tr])

  const startCall = useCallback((to: string, toName: string, callType: 'audio' | 'video') => {
    setOutgoingCall({ to, toName, callType })
    setShowCall(true)
  }, [])

  useEffect(() => {
    if (!nomFamille || !myNumeroH) return
    const socket = getSocket()
    socket.emit('join-family', nomFamille)

    // Un message arrive : on relit le groupe affiché (il peut venir d'un autre
    // groupe — la famille de son conjoint — que le serveur trie)
    const onFamilyMsg = () => { void loadFamilyMessages() }

    socket.on('family-message', onFamilyMsg)

    return () => {
      socket.off('family-message', onFamilyMsg)
    }
    // loadFamilyMessages lit le groupe affiché par groupeRef : inutile de réabonner
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nomFamille, myNumeroH])

  return (
    <>
      <div className="rounded-2xl shadow-lg border border-gray-200 overflow-hidden flex flex-col h-[75vh] bg-white">
        <div className="bg-gray-800 text-white px-4 py-[4px] flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="font-bold text-sm truncate">{groupes.find(g => g.conjoint === groupeConjoint)?.titre || 'Ma famille'}</h3>
          </div>
          {partner && (
            <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
              <button
                onClick={() => startCall(partner.numeroH, `${partner.prenom} ${partner.nomFamille}`, 'audio')}
                className="w-9 h-9 rounded-full bg-gray-700 hover:bg-gray-600 flex items-center justify-center text-lg transition-colors"
                title={t('heritage.call_audio')}
              >
                📞
              </button>
              <button
                onClick={() => startCall(partner.numeroH, `${partner.prenom} ${partner.nomFamille}`, 'video')}
                className="w-9 h-9 rounded-full bg-gray-700 hover:bg-gray-600 flex items-center justify-center text-lg transition-colors"
                title={t('heritage.call_video')}
              >
                📹
              </button>
            </div>
          )}
        </div>

        {groupes.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto px-3 py-2 bg-gray-50 border-b border-gray-100">
            {groupes.map((g) => (
              <button
                key={g.conjoint || 'moi'}
                disabled={!g.ouvert}
                onClick={() => choisirGroupe(g.conjoint)}
                title={g.ouvert ? g.titre : trHors("S'ouvre après un an de couple (dans {a} jour(s))", { a: g.joursRestants || 0 })}
                className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border ${g.conjoint === groupeConjoint ? 'bg-gray-800 text-white border-gray-800' : g.ouvert ? 'bg-white text-gray-700 border-gray-300' : 'bg-gray-100 text-gray-400 border-gray-200'}`}
              >
                {g.ouvert ? '' : '🔒 '}{g.titre}{!g.ouvert && g.joursRestants ? ` · ${g.joursRestants} j` : ''}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-1.5 overflow-x-auto px-3 py-2 bg-white border-b border-gray-100">
          <button
            onClick={() => setFeedFilter('all')}
            className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-colors ${feedFilter === 'all' ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600'}`}
          >
            {tr("💬 Tout (")}{familyMessages.length})
          </button>
          {FAMILLE_CATEGORIES.map(cat => {
            const count = familyMessages.filter(m => (m.category || 'information') === cat.id).length
            const colors = FAMILLE_COLORS[cat.color]
            return (
              <button
                key={cat.id}
                onClick={() => setFeedFilter(feedFilter === cat.id ? 'all' : cat.id)}
                className={`flex-shrink-0 flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${feedFilter === cat.id ? colors.header + ' text-white' : 'bg-gray-100 text-gray-600'}`}
              >
                {cat.icon} {tr(cat.label)}
                {count > 0 && (
                  <span className={`flex items-center gap-0.5 ${feedFilter === cat.id ? 'text-white' : 'text-red-600'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${feedFilter === cat.id ? 'bg-white' : 'bg-red-500'}`} />
                    <span className="text-[9px] font-bold">{count}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="flex-1 bg-gray-100 px-3 py-3 overflow-y-auto">
          {loadingMessages ? (
            <div className="flex items-center justify-center h-full">
              <div className="flex flex-col items-center gap-2 text-gray-500">
                <div className="h-8 w-8 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm">{tr("Chargement des messages...")}</span>
              </div>
            </div>
          ) : familyMessages.length === 0 ? (
            <div className="flex items-center justify-center h-full">
              <div className="text-center text-gray-500 text-sm space-y-2">
                <p>{tr("Aucun message pour le moment.")}</p>
                <p>{tr("Soyez le premier à écrire à votre famille.")}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {familyMessages
                .filter(msg => feedFilter === 'all' || (msg.category || 'information') === feedFilter)
                .map((msg) => {
                const isMe = msg.numeroH === myNumeroH
                const createdAt = msg.createdAt || msg.created_at || new Date().toISOString()
                const cat = FAMILLE_CATEGORIES.find(c => c.id === (msg.category || 'information'))
                const colors = FAMILLE_COLORS[cat?.color || 'blue']

                return (
                  <div key={msg.id} className={`flex gap-2 ${isMe ? 'justify-end' : 'justify-start'}`}>
                    {!isMe && <AvatarPersonne nom={msg.authorName || ''} photo={photos[msg.numeroH]} numeroH={msg.numeroH} />}
                    <div className={`min-w-0 max-w-[82%] rounded-2xl shadow-sm overflow-hidden border-2 bg-white ${isMe ? 'border-green-300' : 'border-gray-100'}`}>
                      <div className={`${colors.header} px-4 py-2.5 flex items-center gap-3`}>
                        <span className="text-3xl leading-none">{cat?.icon || '📰'}</span>
                        <span className="text-white font-bold text-sm tracking-wide uppercase">{tr(cat?.label || 'Information')}</span>
                      </div>
                      <div className="px-4 py-3">
                        <p className={`text-[11px] font-bold mb-1.5 ${isMe ? 'text-right text-green-600' : 'text-green-600'}`}>
                          {isMe ? tr("Moi") : <NomPersonne nom={msg.authorName || tr("Membre de la famille")} numeroH={msg.numeroH} />}
                        </p>
                        {(msg.messageType === 'text' || !msg.messageType) && msg.content && (
                          <p className="text-sm leading-relaxed text-gray-800 whitespace-pre-line break-words">{msg.content}</p>
                        )}
                        {msg.mediaUrl && msg.messageType === 'image' && (
                          <img src={toMediaUrl(msg.mediaUrl)} alt={tr("Pièce jointe")} className="rounded-lg max-h-60 object-cover w-full" />
                        )}
                        {msg.mediaUrl && msg.messageType === 'video' && (
                          <video src={toMediaUrl(msg.mediaUrl)} controls className="rounded-lg max-h-60 w-full" />
                        )}
                        {msg.mediaUrl && msg.messageType === 'audio' && (
                          <LecteurVocal src={toMediaUrl(msg.mediaUrl)} couleur="#16a34a" moi={isMe} />
                        )}
                        {legendeMedia(msg) && <p className="mt-2 text-sm leading-relaxed text-gray-800 whitespace-pre-line break-words">{legendeMedia(msg)}</p>}
                        <p className="text-[10px] text-gray-400 mt-2 text-right">
                          {new Date(createdAt).toLocaleTimeString(localeDate(), { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        <div className="border-t border-gray-200 bg-gray-50 px-3 py-2">
          <div className="relative flex items-center gap-2">
            <div className="flex-1 min-w-0 relative">
              <button
                type="button"
                onClick={() => setShowCategoryGrid(v => !v)}
                title={t('heritage.choose_info_type')}
                className={`absolute left-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full overflow-hidden flex items-center justify-center transition-colors ${showCategoryGrid ? 'bg-green-100' : 'hover:bg-gray-200'}`}
              >
                <span className="text-lg leading-none">{FAMILLE_CATEGORIES.find(c => c.id === newMessageCategory)?.icon}</span>
              </button>
              <input
                type="text"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    sendFamilyMessage()
                  }
                }}
                placeholder={`${FAMILLE_CATEGORIES.find(c => c.id === newMessageCategory)?.label || 'Information'}...`}
                className="w-full min-w-0 pl-12 pr-20 py-2.5 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-green-300 bg-gray-50 text-sm"
              />
              <label
                className={`absolute right-10 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full overflow-hidden flex items-center justify-center text-lg leading-none text-gray-500 hover:text-gray-700 cursor-pointer ${isSending ? 'opacity-50 pointer-events-none' : ''}`}
                title={t('heritage.send_photo_video')}
              >
                📷
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) sendFamilyMediaMessage(file)
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                type="button"
                onClick={sendFamilyMessage}
                disabled={isSending || !newMessage.trim()}
                title={t('btn.send')}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-green-600 hover:bg-green-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white flex items-center justify-center text-sm font-bold transition-colors"
              >
                ✓
              </button>
              {showCategoryGrid && (
                <div className="absolute bottom-11 left-0 z-20 bg-white rounded-xl shadow-lg border border-gray-200 p-2 grid grid-cols-4 gap-1 w-64">
                  {FAMILLE_CATEGORIES.map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => { setNewMessageCategory(cat.id); setShowCategoryGrid(false) }}
                      className={`flex flex-col items-center gap-0.5 py-2 rounded-lg ${newMessageCategory === cat.id ? 'bg-green-100' : 'hover:bg-gray-100'}`}
                      title={cat.label}
                    >
                      <span className="text-lg leading-none">{cat.icon}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Micro : touche → enregistre, ➤ envoie (30 s max) */}
            <MicroVocal
              onEnvoyer={sendFamilyMediaMessage}
              desactive={isSending}
              couleur="#16a34a"
              className="flex-shrink-0 w-11 h-11 rounded-full overflow-hidden flex items-center justify-center text-xl leading-none transition-all bg-gray-200 hover:bg-green-100 text-gray-600 hover:text-green-700 disabled:opacity-50"
            />
          </div>
        </div>
      </div>

      {showCall && myNumeroH && (
        <CallModal
          socket={getSocket()}
          currentUser={{ numeroH: myNumeroH, prenom, nomFamille }}
          outgoingCall={outgoingCall ?? undefined}
          onClose={() => {
            setShowCall(false)
            setOutgoingCall(null)
          }}
        />
      )}
    </>
  )
}
