import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { getSessionUser, isMasterAdmin } from '../utils/auth'
import PaymentModal from '../components/PaymentModal'
import ImageCropper from '../components/ImageCropper'
import { SelectDestination, ModifierLienPublicite, ModifierAnnonce, type TextesAnnonce } from '../components/ChoixLienPublicite'
import { annonceModifiable } from '../utils/destinationsPublicite'

// Même format que la bannière affichée dans AdCarousel.tsx (aspectRatio: '4 / 1')
// — recadrer à ce format exact avant l'envoi permet de savoir précisément ce
// que la publicité affichera, avant même sa publication.
const PUB_ASPECT = 4
const PUB_OUTPUT_WIDTH = 1200
const PUB_OUTPUT_HEIGHT = 300


interface MaPublicite {
  /** Calculé par le serveur : publié et pas encore expiré (vrai, ou « t » selon la base) */
  en_ligne?: boolean | string;
  expire_le?: string | null;
  id: string;
  image_url?: string | null;
  lien?: string | null;
  description?: string | null;
  bouton_texte?: string | null;
  raison_refus?: string | null;
  statut?: string | null;
  titre?: string | null;
  created_at?: string | null;
}
const API = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '')

const STATUT_INFO: Record<string, { label: string; bg: string; text: string }> = {
  en_attente: { label: '⏳ En attente d\'approbation', bg: 'bg-amber-100', text: 'text-amber-700' },
  approuve:   { label: '✅ Approuvée', bg: 'bg-green-100', text: 'text-green-700' },
  refuse:     { label: '❌ Refusée', bg: 'bg-red-100', text: 'text-red-700' },
}

export default function Publicite() {
  const { tr } = useTraduction()
  const navigate = useNavigate()
  const token = localStorage.getItem('token')
  const fileRef = useRef<HTMLInputElement>(null)

  const [prix, setPrix] = useState<number | null>(null)
  const [zone, setZone] = useState('')
  const [loading, setLoading] = useState(false)
  const [mesPublicites, setMesPublicites] = useState<MaPublicite[]>([])
  const [onglet, setOnglet] = useState<'publier' | 'mes-publicites'>('publier')
  const [showPayment, setShowPayment] = useState(false)
  const [payingId, setPayingId] = useState('')
  const [image, setImage] = useState<File | null>(null)
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null)
  const [lien, setLien] = useState('')
  const [titre, setTitre] = useState('')
  const [description, setDescription] = useState('')
  const [boutonTexte, setBoutonTexte] = useState('')
  const [erreur, setErreur] = useState('')
  const admin = isMasterAdmin(getSessionUser())

  useEffect(() => {
    const user = getSessionUser()
    if (!user) { navigate('/login'); return }

    Promise.all([
      fetch(`${API}/api/publicites/prix`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json()).then(d => { if (d.success) { setPrix(d.prix); setZone(d.zone); } }),
      chargerMesPublicites(),
    ])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [])

  async function chargerMesPublicites() {
    try {
      const r = await fetch(`${API}/api/publicites/mes-publicites`, { headers: { Authorization: `Bearer ${token}` } })
      const d = await r.json()
      if (d.success) setMesPublicites(d.publicites)
    } catch { /* non bloquant */ }
  }

  async function soumettre(e: React.FormEvent) {
    e.preventDefault()
    setErreur('')

    setLoading(true)
    try {
      const formData = new FormData()
      if (image) formData.append('image', image)
      if (titre.trim()) formData.append('titre', titre.trim())
      if (description.trim()) formData.append('description', description.trim())
      if (boutonTexte.trim()) formData.append('boutonTexte', boutonTexte.trim())
      if (lien.trim()) formData.append('lien', lien.trim())

      const r = await fetch(`${API}/api/publicites/soumettre`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const d = await r.json()
      if (!d.success) { setErreur(trHors(d.message || 'Erreur.')); return }

      setImage(null)
      setLien('')
      setTitre('')
      setDescription('')
      setBoutonTexte('')
      if (fileRef.current) fileRef.current.value = ''
      alert(trHors(d.message || 'Publicité envoyée ! Un administrateur va l\'examiner avant que vous puissiez payer.'))
      setOnglet('mes-publicites')
      chargerMesPublicites()
    } catch {
      setErreur(tr("Erreur de connexion."))
    } finally {
      setLoading(false)
    }
  }

  async function publierGratuitementAdmin(id: string) {
    try {
      const r = await fetch(`${API}/api/publicites/${id}/activer-admin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const d = await r.json()
      if (!d.success) { alert(trHors(d.message || 'Erreur.')); return }
      chargerMesPublicites()
    } catch {
      alert(tr("Erreur de connexion."))
    }
  }

  async function enregistrerLien(id: string, nouveauLien: string): Promise<string | null> {
    try {
      const r = await fetch(`${API}/api/publicites/${id}/lien`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ lien: nouveauLien }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) return d.message || "Le lien n'a pas été enregistré. Réessayez."
      setMesPublicites(prev => prev.map(p => p.id === id ? { ...p, lien: d.lien } : p))
      return null
    } catch {
      return 'Erreur de connexion : le lien n\'a pas été enregistré.'
    }
  }

  async function enregistrerTextes(id: string, textes: TextesAnnonce): Promise<string | null> {
    try {
      const r = await fetch(`${API}/api/publicites/${id}/textes`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(textes),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) return d.message || "L'annonce n'a pas été enregistrée. Réessayez."
      setMesPublicites(prev => prev.map(p => p.id === id ? { ...p, ...d.publicite } : p))
      return null
    } catch {
      return 'Erreur de connexion : l\'annonce n\'a pas été enregistrée.'
    }
  }

  async function retirerPublicite(id: string) {
    if (!confirm(tr("Retirer cette publicité ?"))) return
    try {
      const res = await fetch(`${API}/api/publicites/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false) {
        alert(trHors(data.message || 'Le retrait a échoué. Réessayez.'))
      }
    } catch {
      alert(tr("Le retrait a échoué : vérifiez votre connexion."))
    }
    chargerMesPublicites()
  }

  const fmt = (n: number) => n.toLocaleString('fr-GN') + ' GNF'
  const fmtDate = (d: string) => new Date(d).toLocaleDateString(localeDate(), { day: '2-digit', month: 'long', year: 'numeric' })

  return (
    <div className="min-h-screen bg-gray-50">

      {/* Header */}
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 min-h-14 py-1.5 flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">←</button>
          <div className="h-5 w-px bg-gray-200" />
          <h1 className="font-bold text-gray-800">{tr("Publicité")}</h1>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">

        {/* Onglets */}
        <div className="flex rounded-xl overflow-hidden border border-gray-200 bg-white shadow-sm">
          {([
            { id: 'publier',        label: '➕ Proposer une publicité' },
            { id: 'mes-publicites', label: '📋 Mes publicités' },
          ] as const).map(t => (
            <button key={t.id} onClick={() => setOnglet(t.id)}
              className={`flex-1 py-3 text-sm font-bold transition-all ${onglet === t.id ? 'bg-emerald-600 text-white' : 'text-gray-500 hover:text-gray-700'}`}>
              {tr(t.label)}
            </button>
          ))}
        </div>

        {/* ── ONGLET PUBLIER ── */}
        {onglet === 'publier' && (
          <>
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2">
                <p className="font-bold text-emerald-900">{admin ? tr("Publication administrateur") : tr("Prix de publication")}</p>
                {!admin && prix !== null && (
                  <span className="text-2xl font-black text-emerald-700 whitespace-nowrap">{fmt(prix)}<span className="text-sm font-semibold">{tr("/mois")}</span></span>
                )}
              </div>
              {admin ? (
                <ul className="text-sm text-emerald-700 space-y-1">
                  <li>{tr("• Votre publicité défile sur la page Famille")}</li>
                  <li>{tr("• Publiée immédiatement, sans approbation ni paiement")}</li>
                  <li>{tr("• Aucune limite : publiez autant de publicités que vous voulez")}</li>
                </ul>
              ) : (
                <ul className="text-sm text-emerald-700 space-y-1">
                  <li>{tr("• Votre publicité défile sur la page Famille")}</li>
                  <li>{tr("• Un administrateur examine d'abord votre image")}</li>
                  <li>{tr("• Une fois approuvée, vous payez pour la mettre en ligne 30 jours")}</li>
                  {zone === 'hors_afrique' && <li className="text-amber-700">{tr("• Tarif international appliqué")}</li>}
                </ul>
              )}
            </div>

            <form onSubmit={soumettre} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  {tr("Image de la publicité")}{" "}<span className="font-normal text-gray-400">{tr("(optionnel)")}</span>
                </label>
                <input ref={fileRef} type="file" accept="image/*"
                  onChange={e => { const f = e.target.files?.[0]; if (f) setPendingCropFile(f); }}
                  className="w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-emerald-600 file:text-white file:font-semibold file:text-sm" />
                {image && (
                  <div className="mt-3 relative rounded-xl overflow-hidden border border-gray-200" style={{ aspectRatio: '4 / 1' }}>
                    <img src={URL.createObjectURL(image)} alt={tr("Aperçu")} className="absolute inset-0 w-full h-full object-cover" />
                  </div>
                )}
                {image && (
                  <button type="button" onClick={() => setPendingCropFile(image)} className="mt-2 text-xs text-emerald-700 font-semibold hover:underline">
                    {tr("✂️ Réajuster le cadrage")}
                  </button>
                )}
                <p className="text-xs text-gray-400 mt-1">
                  {tr("Format 4:1 (large et bas) — exactement celui utilisé par votre publicité une fois publiée.")}
                </p>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  {tr("Titre")}{" "}<span className="font-normal text-gray-400">{tr("(optionnel)")}</span>
                </label>
                <input type="text" value={titre} onChange={e => setTitre(e.target.value)} maxLength={120}
                  placeholder={tr("Ex : Menuiserie Barry — meubles sur mesure")}
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
                <p className="text-xs text-gray-400 mt-1">{tr("Affiché en gros sur votre publicité.")}</p>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  {tr("Description")}{" "}<span className="font-normal text-gray-400">{tr("(optionnel)")}</span>
                </label>
                <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={300} rows={2}
                  placeholder={tr("Ex : Livraison à Conakry, devis gratuit")}
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 resize-none" />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  {tr("Texte du bouton")}{" "}<span className="font-normal text-gray-400">{tr("(optionnel)")}</span>
                </label>
                <input type="text" value={boutonTexte} onChange={e => setBoutonTexte(e.target.value)} maxLength={40}
                  placeholder={tr("Ex : Nous contacter")}
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  {tr("Page ouverte au clic")}
                </label>
                <SelectDestination value={lien} onChange={setLien} pub={{ titre, description, bouton_texte: boutonTexte }} />
                <p className="text-xs text-gray-400 mt-1">{tr("Si quelqu'un appuie sur votre publicité, il arrive directement sur cette page.")}</p>
              </div>

              {erreur && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-semibold">
                  ⚠️ {trHors(erreur)}
                </div>
              )}

              <button type="submit" disabled={loading}
                className="w-full py-3.5 rounded-xl font-black text-white text-sm disabled:opacity-50 transition-all bg-emerald-600 hover:bg-emerald-700">
                {loading ? tr("⏳ Envoi en cours...") : admin ? tr("🚀 Publier maintenant") : tr("📤 Envoyer pour approbation")}
              </button>
            </form>
          </>
        )}

        {/* ── ONGLET MES PUBLICITÉS ── */}
        {onglet === 'mes-publicites' && (
          <div className="space-y-3">
            {mesPublicites.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-400">
                <p className="text-3xl mb-3">📭</p>
                <p className="font-semibold">{tr("Vous n'avez pas encore proposé de publicité.")}</p>
                <button onClick={() => setOnglet('publier')}
                  className="mt-4 px-5 py-2 bg-emerald-600 text-white rounded-xl text-sm font-bold">
                  {tr("Proposer ma première publicité")}
                </button>
              </div>
            ) : mesPublicites.map(p => {
              const enLigne = p.en_ligne === true || p.en_ligne === 't'
              const statutInfo = STATUT_INFO[p.statut] || STATUT_INFO.en_attente
              return (
                <div key={p.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                  <div className="flex items-start gap-3">
                    {p.image_url
                      ? <img src={p.image_url.startsWith('http') ? p.image_url : `${API}${p.image_url}`} alt="" className="w-20 h-20 object-cover rounded-xl border border-gray-200 flex-shrink-0" />
                      : <div className="w-20 h-20 rounded-xl border border-gray-200 flex-shrink-0 bg-gray-100 flex items-center justify-center text-gray-400 text-[10px] text-center">{tr("Sans image")}</div>}
                    <div className="flex-1 min-w-0">
                      {p.titre && <p className="font-bold text-gray-900 text-sm truncate">{p.titre}</p>}
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${enLigne ? 'bg-green-100 text-green-700' : statutInfo.bg + ' ' + statutInfo.text}`}>
                        {enLigne ? tr("🟢 En ligne") : statutInfo.label}
                      </span>
                      {p.statut === 'refuse' && p.raison_refus && (
                        <p className="text-xs text-red-500 mt-1">{tr("Raison :")}{" "}{p.raison_refus}</p>
                      )}
                      {enLigne && p.expire_le && (
                        <p className="text-xs text-gray-400 mt-1">{tr("Expire le")}{" "}{fmtDate(p.expire_le)}</p>
                      )}
                      {enLigne && !p.expire_le && (
                        <p className="text-xs text-gray-400 mt-1">{tr("Reste en ligne jusqu'à ce que vous la retiriez")}</p>
                      )}
                      <div className="flex flex-wrap gap-3 mt-2">
                        {!enLigne && p.statut !== 'refuse' && admin && (
                          <button
                            onClick={() => publierGratuitementAdmin(p.id)}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg"
                          >
                            {tr("🚀 Publier gratuitement")}
                          </button>
                        )}
                        {p.statut === 'approuve' && !enLigne && !admin && (
                          <button
                            onClick={() => { setPayingId(p.id); setShowPayment(true) }}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg"
                          >
                            {tr("💳 Payer et publier")}
                          </button>
                        )}
                        {enLigne && (
                          <button onClick={() => retirerPublicite(p.id)}
                            className="text-xs text-red-500 hover:text-red-700 font-semibold">
                            {tr("Retirer")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {p.statut !== 'refuse' && (annonceModifiable(p.created_at)
                    ? <ModifierAnnonce pub={p} enregistrer={enregistrerTextes} />
                    : <ModifierLienPublicite pub={p} enregistrer={enregistrerLien} />)}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {pendingCropFile && (
        <ImageCropper
          file={pendingCropFile}
          aspect={PUB_ASPECT}
          outputWidth={PUB_OUTPUT_WIDTH}
          outputHeight={PUB_OUTPUT_HEIGHT}
          title={tr("Ajuster votre publicité (format 4:1)")}
          onCancel={() => { setPendingCropFile(null); if (!image && fileRef.current) fileRef.current.value = '' }}
          onConfirm={(cropped) => { setImage(cropped); setPendingCropFile(null) }}
        />
      )}

      {showPayment && prix && payingId && (
        <PaymentModal
          isOpen={showPayment}
          onClose={() => setShowPayment(false)}
          onSuccess={() => {
            setShowPayment(false)
            alert(tr("Paiement confirmé ! Votre publicité est maintenant en ligne."))
            setOnglet('mes-publicites')
            chargerMesPublicites()
          }}
          amount={prix}
          currency="GNF"
          purpose="publication_pub"
          relatedId={payingId}
          description="Publication publicité — page Famille"
        />
      )}
    </div>
  )
}
