import { trHors } from "../../i18n/traduction";
import { useTraduction } from "../../i18n/traduction";
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { VideoRecorder } from '../../components/VideoRecorder'
import { FAMILLES, ETHNIES } from '../../utils/constants'
import BoutonRetour from '../../components/BoutonRetour'

interface DeceasedWrittenData {
  prenom: string
  genre: 'HOMME' | 'FEMME'
  numeroHPere: string
  numeroHMere: string
  continent: string
  dateNaissance: string
  pays: string
  region: string
  ethnie: string
  famille: string
  dateDeces: string
  religion: string
  lieuDeces: string
  causeDeces: string
  video: Blob | null
  photo: File | null
  decet: string
  generation: string
  relationDeclarant: string
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002'

export function DeceasedWrittenForm() {
  const { tr } = useTraduction()
  const [data, setData] = useState<DeceasedWrittenData>({
    prenom: '',
    genre: 'HOMME',
    numeroHPere: '',
    numeroHMere: '',
    continent: 'Afrique',
    dateNaissance: '',
    pays: '',
    region: '',
    ethnie: '',
    famille: '',
    dateDeces: '',
    religion: '',
    lieuDeces: '',
    causeDeces: '',
    video: null,
    photo: null,
    decet: '',
    generation: '',
    relationDeclarant: ''
  })
  const [submitting, setSubmitting] = useState(false)
  const [step, setStep] = useState<'form' | 'video'>('form')
  const navigate = useNavigate()

  const calculateDecet = (dateDeces: string): string => {
    if (!dateDeces) return ''
    const deathDate = new Date(dateDeces)
    const deathYear = deathDate.getFullYear()
    const anneeDepart = -3869 // 3870 av. J.-C.
    const ecart = deathYear - anneeDepart
    const decetIndex = Math.floor(ecart / 63) + 1
    const decetNumber = Math.max(1, Math.min(200, decetIndex))
    return `D${decetNumber}`
  }

  const calculateGeneration = (dateNaissance: string): string => {
    if (!dateNaissance) return ''
    const birthDate = new Date(dateNaissance)
    const birthYear = birthDate.getFullYear()
    const anneeDepart = -4003
    const ecart = birthYear - anneeDepart
    const generationIndex = Math.floor(ecart / 63) + 1
    const generationNumber = Math.max(1, Math.min(200, generationIndex))
    return `G${generationNumber}`
  }



  const handleVideoRecorded = (videoBlob: Blob) => {
    setData(prev => ({ ...prev, video: videoBlob }))
  }

  const handleSubmit = async () => {
    if (!data.relationDeclarant) {
      alert(tr("Merci de choisir votre lien de parenté avec ce défunt (mère, père, fils, fille, etc.)."))
      return
    }
    if (submitting) return
    setSubmitting(true)

    try {
      const token = localStorage.getItem('token')

      // Convertir la photo en base64 si présente
      let photoBase64: string | null = null
      if (data.photo) {
        photoBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.onerror = reject
          reader.readAsDataURL(data.photo as File)
        })
      }

      const payload = {
        prenom: data.prenom.trim(),
        nomFamille: data.famille || '',
        genre: data.genre,
        numeroHPere: data.numeroHPere || null,
        numeroHMere: data.numeroHMere || null,
        dateNaissance: data.dateNaissance || null,
        dateDeces: data.dateDeces || null,
        anneeDeces: data.dateDeces ? new Date(data.dateDeces).getFullYear() : null,
        causeDeces: data.causeDeces || null,
        lieuDeces: data.lieuDeces || null,
        religion: data.religion || null,
        ethnie: data.ethnie || null,
        pays: data.pays || null,
        regionOrigine: data.region || null,
        decet: calculateDecet(data.dateDeces),
        generation: calculateGeneration(data.dateNaissance),
        photo: photoBase64,
        // Le lien choisi place le défunt au bon endroit de l'arbre (il n'était jamais envoyé)
        additionalInfo: { relationAvecDeclarant: data.relationDeclarant || 'inconnu' }
      }

      const res = await fetch(`${API_BASE}/api/family-tree/add-deceased`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
      })
      const result = await res.json()

      if (result.success) {
        alert(trHors("✅ Défunt enregistré avec succès !\n\nNuméroHD attribué automatiquement : {numero}\n\nIl apparaîtra dans l'arbre généalogique familial.", { numero: result.numeroHD }))
        navigate('/famille/moi/arbre')
      } else {
        alert(trHors(result.message || "Impossible d'enregistrer le défunt."))
      }
    } catch {
      alert(tr("Erreur de connexion au serveur. Vérifiez votre connexion."))
    } finally {
      setSubmitting(false)
    }
  }

  if (step === 'form') {
    return (
      <div className="stack">
        <BoutonRetour secours="/defunt" className="self-start m-3 mb-0" />
        <h2>{tr("Informations du défunt (enregistrement par écrit)")}</h2>
        <div className="card">
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Prénom du défunt")}</label>
                <input
                  value={data.prenom}
                  onChange={(e) => setData(prev => ({ ...prev, prenom: e.target.value }))}
                  className={data.prenom.trim() ? 'border-green-500' : ''}
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Genre")}</label>
                <select
                  value={data.genre}
                  onChange={(e) => setData(prev => ({ ...prev, genre: e.target.value as DeceasedWrittenData['genre'] }))}
                >
                  <option value="HOMME">{tr("Homme")}</option>
                  <option value="FEMME">{tr("Femme")}</option>
                </select>
              </div>
            </div>
          </div>

          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("NuméroH/HD (Père)")}</label>
                <input
                  value={data.numeroHPere}
                  onChange={(e) => setData(prev => ({ ...prev, numeroHPere: e.target.value }))}
                  placeholder="Ex: G1C1P1R1E1F1 1"
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("NuméroH/HD (Mère)")}</label>
                <input
                  value={data.numeroHMere}
                  onChange={(e) => setData(prev => ({ ...prev, numeroHMere: e.target.value }))}
                  placeholder="Ex: G1C1P1R1E1F1 2"
                />
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Continent")}</label>
                <select
                  value={data.continent}
                  onChange={(e) => setData(prev => ({ ...prev, continent: e.target.value }))}
                >
                  <option value="Afrique">{tr("Afrique")}</option>
                </select>
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Date de naissance")}</label>
                <input
                  type="date"
                  value={data.dateNaissance}
                  onChange={(e) => {
                    const generation = calculateGeneration(e.target.value)
                    setData(prev => ({ ...prev, dateNaissance: e.target.value, generation }))
                  }}
                />
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Pays")}</label>
                <select
                  value={data.pays}
                  onChange={(e) => setData(prev => ({ ...prev, pays: e.target.value }))}
                >
                  <option value="">{tr("Sélectionner")}</option>
                  <option value="Égypte">{tr("Égypte")}</option>
                  <option value="Guinée">{tr("Guinée")}</option>
                </select>
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Région")}</label>
                <select
                  value={data.region}
                  onChange={(e) => setData(prev => ({ ...prev, region: e.target.value }))}
                >
                  <option value="">{tr("Sélectionner")}</option>
                  <option value="Basse-Guinée">{tr("Basse-Guinée")}</option>
                  <option value="Fouta-Djallon">{tr("Fouta-Djallon")}</option>
                  <option value="Haute-Guinée">{tr("Haute-Guinée")}</option>
                  <option value="Guinée forestière">{tr("Guinée forestière")}</option>
                </select>
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Ethnie")}</label>
                <select
                  value={data.ethnie}
                  onChange={(e) => setData(prev => ({ ...prev, ethnie: e.target.value }))}
                  className={data.ethnie ? 'border-green-500' : ''}
                >
                  <option value="">{tr("🌍 Sélectionner une ethnie")}</option>
                  {ETHNIES.map(ethnie => (
                    <option key={ethnie} value={ethnie}>{ethnie}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Famille")}</label>
                <select
                  value={data.famille}
                  onChange={(e) => setData(prev => ({ ...prev, famille: e.target.value }))}
                  className={data.famille ? 'border-green-500' : ''}
                >
                  <option value="">{tr("👨‍👩‍👧‍👦 Sélectionner un nom de famille")}</option>
                  {FAMILLES.map(famille => (
                    <option key={famille} value={famille}>{famille}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Date de décès")}</label>
                <input
                  type="date"
                  value={data.dateDeces}
                  onChange={(e) => {
                    const decet = calculateDecet(e.target.value)
                    setData(prev => ({ ...prev, dateDeces: e.target.value, decet }))
                  }}
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Lieu de décès")}</label>
                <input
                  value={data.lieuDeces}
                  onChange={(e) => setData(prev => ({ ...prev, lieuDeces: e.target.value }))}
                  placeholder={tr("Ville / village / hôpital...")}
                />
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Cause du décès")}</label>
                <input
                  value={data.causeDeces}
                  onChange={(e) => setData(prev => ({ ...prev, causeDeces: e.target.value }))}
                  placeholder={tr("Ex: maladie, accident, vieillesse...")}
                />
              </div>
            </div>
          </div>

          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Votre lien avec ce défunt")}</label>
                <select
                  value={data.relationDeclarant}
                  onChange={(e) => setData(prev => ({ ...prev, relationDeclarant: e.target.value }))}
                >
                  <option value="">{tr("Choisir un lien de parenté")}</option>
                  <option value="pere">{tr("Père")}</option>
                  <option value="mere">{tr("Mère")}</option>
                  <option value="fils">{tr("Fils")}</option>
                  <option value="fille">{tr("Fille")}</option>
                  <option value="frere">{tr("Frère")}</option>
                  <option value="soeur">{tr("Sœur")}</option>
                  <option value="grand-pere-paternel">{tr("Grand-père (côté père)")}</option>
                  <option value="grand-mere-paternelle">{tr("Grand-mère (côté père)")}</option>
                  <option value="grand-pere-maternel">{tr("Grand-père (côté mère)")}</option>
                  <option value="grand-mere-maternelle">{tr("Grand-mère (côté mère)")}</option>
                  <option value="oncle-paternel">{tr("Oncle (côté père)")}</option>
                  <option value="oncle-maternel">{tr("Oncle (côté mère)")}</option>
                  <option value="tante-paternelle">{tr("Tante (côté père)")}</option>
                  <option value="tante-maternelle">{tr("Tante (côté mère)")}</option>
                  <option value="cousin-paternel">{tr("Cousin (côté père)")}</option>
                  <option value="cousin-maternel">{tr("Cousin (côté mère)")}</option>
                  <option value="cousine-paternelle">{tr("Cousine (côté père)")}</option>
                  <option value="cousine-maternelle">{tr("Cousine (côté mère)")}</option>
                  <option value="neveu">{tr("Neveu")}</option>
                  <option value="niece">{tr("Nièce")}</option>
                  <option value="arriere-grand-pere">{tr("Arrière grand-père")}</option>
                  <option value="arriere-grand-mere">{tr("Arrière grand-mère")}</option>
                  <option value="autre">{tr("Autre membre de la famille")}</option>
                </select>
                <small className="text-sm text-gray-600">
                  {tr("Ce lien permet de placer correctement ce défunt dans l'arbre.")}
                </small>
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Religion")}</label>
                <input
                  value={data.religion}
                  onChange={(e) => setData(prev => ({ ...prev, religion: e.target.value }))}
                  placeholder={tr("Ex: Islam, Christianisme...")}
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Photo de preuve d'existence")}</label>
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) setData(prev => ({ ...prev, photo: file }))
                  }}
                />
              </div>
            </div>
          </div>
          
          <div className="row">
            <div className="col-6">
              <div className="field">
                <label>{tr("Génération (auto)")}</label>
                <input
                  value={data.generation}
                  readOnly
                  className="readonly"
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Décet (auto)")}</label>
                <input
                  value={data.decet}
                  readOnly
                  className="readonly"
                />
              </div>
            </div>
          </div>
          
          <div className="actions">
            <button
              className="btn"
              onClick={() => setStep('video')}
              disabled={!data.prenom.trim() || !data.dateDeces || !data.pays || !data.region || !data.ethnie || !data.famille}
            >
              {tr("Passer à la vidéo (optionnel)")}
            </button>
            <button
              className="btn"
              onClick={handleSubmit}
              disabled={submitting || !data.prenom.trim() || !data.dateDeces || !data.pays || !data.region || !data.ethnie || !data.famille || !data.relationDeclarant}
            >
              {submitting ? tr("Enregistrement...") : tr("Enregistrer sans vidéo")}
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (step === 'video') {
    return (
      <div className="stack">
        <h2>{tr("Vidéo du défunt (optionnelle)")}</h2>
        <div className="card">
          <VideoRecorder
            onVideoRecorded={handleVideoRecorded}
            maxDuration={10}
          />
          <div className="actions">
            <button className="btn secondary" onClick={() => setStep('form')}>
              {tr("Retour au formulaire")}
            </button>
            <button className="btn" onClick={handleSubmit} disabled={submitting}>
              {submitting ? tr("Enregistrement...") : tr("Terminer et enregistrer")}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return null
}
