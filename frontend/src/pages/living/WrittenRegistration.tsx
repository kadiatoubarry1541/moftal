import { trHors } from "../../i18n/traduction";
import { useState, useMemo } from 'react'
import { useTraduction } from "../../i18n/traduction";
import RecadrerPhoto from '../../components/RecadrerPhoto'
import { useNavigate } from 'react-router-dom'
import { api } from '../../utils/api'
import { uploadForRegistration } from '../../utils/uploadMedia'
import { getAllCountries, getRegionsByCountry, getContinentAndRegionByCountry, getPrefecturesByRegion, WORLD_GEOGRAPHY } from '../../utils/worldGeography'
import { ETHNIES, FAMILLES } from '../../utils/constants'
import { getCountryGeoLabels } from '../../utils/countryGeoStructure'
import ActiviteChoix from '../../components/ActiviteChoix'
import { calculateGeneration, genererNumeroH } from '../../utils/numeroHIdentite'

interface WrittenData {
  numeroHPere: string
  numeroHMere: string
  continent: string
  continentCode: string
  dateNaissance: string
  pays: string
  paysCode: string
  region: string
  regionCode: string
  prefecture: string
  prefectureCode: string
  sousPrefecture: string
  sousPrefectureCode: string
  quartier: string
  quartierCode: string
  ethnie: string
  famille: string
  // Champs libres quand l'utilisateur choisit "Autre"
  ethnieAutre?: string
  familleAutre?: string
  activiteDoc?: File | null
  activitePreuve?: File | null
  specialite?: string              // Spécialité dans l'activité principale
  statutMatrimonial?: string       // Statut matrimonial
  prenom: string
  telephone: string
  email: string
  religion: string
  generation: string
  password: string
  confirmPassword: string
  photo: File | null
  photoPreview: string | null
  genre: string
  handicap: string
  activite1: string
  activite2: string
  activite3: string
  lieu1: string
  lieu2: string
  lieu3: string
  numeroH?: string
}

export function WrittenRegistration() {
  const { tr } = useTraduction()
  const [data, setData] = useState<WrittenData>({
    numeroHPere: '',
    numeroHMere: '',
    continent: '',
    continentCode: '',
    dateNaissance: '',
    pays: '',
    paysCode: '',
    region: '',
    regionCode: '',
    prefecture: '',
    prefectureCode: '',
    sousPrefecture: '',
    sousPrefectureCode: '',
    quartier: '',
    quartierCode: '',
    ethnie: '',
    famille: '',
    ethnieAutre: '',
    familleAutre: '',
    activiteDoc: null,
    activitePreuve: null,
    specialite: '',
    statutMatrimonial: '',
    prenom: '',
    telephone: '',
    email: '',
    religion: '',
    generation: '',
    password: '',
    confirmPassword: '',
    photo: null,
    photoPreview: null,
    genre: 'HOMME',
    handicap: '',
    activite1: '',
    activite2: '',
    activite3: '',
    lieu1: '',
    lieu2: '',
    lieu3: ''
  })

  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [hasShownReminder, setHasShownReminder] = useState(false)
  const [validationErrors, setValidationErrors] = useState<Set<string>>(new Set())
  const [paysSectionExpanded, setPaysSectionExpanded] = useState(true)
  const navigate = useNavigate()

  const countries = useMemo(
    () =>
      getAllCountries()
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })),
    []
  )
  const regions = useMemo(
    () => (data.paysCode ? getRegionsByCountry(data.paysCode) : []),
    [data.paysCode]
  )

  // Mémorisé pour éviter de recalculer à chaque rendu
  const prefectures = useMemo(
    () => data.regionCode ? getPrefecturesByRegion(data.regionCode, data.paysCode, data.continentCode) : [],
    [data.regionCode, data.paysCode, data.continentCode]
  )

  // Labels géographiques dynamiques selon le pays sélectionné
  const geoLabels = useMemo(() => {
    const countryName = countries.find(
      (c) => c.code === data.paysCode && c.continentCode === data.continentCode
    )?.name || ''
    return getCountryGeoLabels(countryName)
  }, [data.paysCode, data.continentCode, countries])

  const paysComplete = !!(data.paysCode && data.region?.trim() && data.prefecture?.trim() && data.sousPrefecture?.trim() && data.quartier?.trim())
  const paysSummary = paysComplete
    ? [countries.find((c) => c.code === data.paysCode && c.continentCode === data.continentCode)?.name || data.pays, data.region?.trim(), data.prefecture?.trim(), data.sousPrefecture?.trim(), data.quartier?.trim()].filter(Boolean).join(' › ')
    : ''

  // La section Pays se referme uniquement quand l'utilisateur quitte le bloc (onBlur)
  const handlePaysSectionBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    // Si le focus reste dans le bloc, ne pas fermer
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    if (paysComplete) setPaysSectionExpanded(false)
  }


  const validateRequiredFields = (): boolean => {
    const errors = new Set<string>()

    const hasCustomActivite = !!data.activite1.trim()
    const hasEthnie =
      data.ethnie === 'Autre' ? !!(data.ethnieAutre && data.ethnieAutre.trim()) : !!data.ethnie
    const hasFamille =
      data.famille === 'Autre' ? !!(data.familleAutre && data.familleAutre.trim()) : !!data.famille

    if (!data.paysCode) errors.add('paysCode')
    if (!(data.region && data.region.trim())) errors.add('region')
    if (!(data.prefecture && data.prefecture.trim())) errors.add('prefecture')
    if (!(data.sousPrefecture && data.sousPrefecture.trim())) errors.add('sousPrefecture')
    if (!(data.quartier && data.quartier.trim())) errors.add('quartier')
    if (!hasEthnie) errors.add('ethnie')
    if (!hasFamille) errors.add('famille')
    if (!data.prenom) errors.add('prenom')
    if (!data.dateNaissance) errors.add('dateNaissance')
    if (!hasCustomActivite) errors.add('activite1')
    if (!data.email) errors.add('email')
    if (!data.telephone) errors.add('telephone')
    if (!data.password) errors.add('password')
    if (!data.confirmPassword) errors.add('confirmPassword')
    if (data.password && data.confirmPassword && data.password !== data.confirmPassword) {
      errors.add('confirmPassword')
    }
    if (!data.religion) errors.add('religion')
    if (!data.photo && !data.photoPreview) errors.add('photo')

    setValidationErrors(errors)
    return errors.size === 0
  }

  const getFieldClassName = (fieldName: string, hasValue: boolean): string => {
    const baseClass =
      'w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500'
    if (validationErrors.has(fieldName)) {
      return `${baseClass} border-red-500 border-2`
    }
    if (hasValue) {
      return `${baseClass} border-green-500`
    }
    return `${baseClass} border-gray-300`
  }

  const [photoARecadrer, setPhotoARecadrer] = useState<File | null>(null)
  const handlePhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      if (!file.type.startsWith('image/')) {
        alert(tr("Veuillez sélectionner un fichier image valide."))
        return
      }
      if (file.size > 10 * 1024 * 1024) {
        alert(tr("La photo doit faire moins de 10MB."))
        return
      }
      // D'abord le recadrage dans le cercle (photo produite : 512 px, JPEG)
      setPhotoARecadrer(file)
    }
    event.target.value = ''
  }

  const removePhoto = () => {
    setData((prev) => ({
      ...prev,
      photo: null,
      photoPreview: null
    }))
  }


  const showCredentialsReminder = (numeroH: string, password: string) => {
    if (!numeroH || !password || hasShownReminder) return
    setHasShownReminder(true)
    alert(
      trHors("Retenez bien votre NumeroH et votre mot de passe afin d'avoir toujours accès à votre compte.") + "\n\n" +
        `NumeroH : ${numeroH}\n` +
        `${trHors("Mot de passe")} : ${password}`
    )
  }

  const handleSubmit = async () => {
    if (loading) return
    if (!validateRequiredFields()) {
      alert(tr("Veuillez remplir tous les champs obligatoires (marqués en rouge)."))
      const firstErrorField = document.querySelector('.border-red-500')
      if (firstErrorField) {
        firstErrorField.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    setLoading(true)

    // Normaliser les champs \"Autre\" pour l'activité, l'ethnie et la famille
    const effectiveActivite1 = data.activite1.trim()
    const effectiveEthnie =
      data.ethnie === 'Autre' && data.ethnieAutre?.trim()
        ? data.ethnieAutre.trim()
        : data.ethnie
    const effectiveFamille =
      data.famille === 'Autre' && data.familleAutre?.trim()
        ? data.familleAutre.trim()
        : data.famille

    const normalizedForm: WrittenData = {
      ...data,
      activite1: effectiveActivite1,
      ethnie: effectiveEthnie,
      famille: effectiveFamille
    }

    const numeroH = await genererNumeroH(normalizedForm)

    const { continentCode: infContinentCode } = normalizedForm.paysCode ? getContinentAndRegionByCountry(normalizedForm.paysCode) : { continentCode: 'C1' }
    const continentName = WORLD_GEOGRAPHY.find((c) => c.code === (normalizedForm.continentCode || infContinentCode))?.name || ''
    const inferred = {
      paysCode: normalizedForm.paysCode,
      pays: countries.find((c) => c.code === normalizedForm.paysCode && c.continentCode === normalizedForm.continentCode)?.name || normalizedForm.pays,
      continent: continentName,
      continentCode: normalizedForm.continentCode || infContinentCode,
      regionCode: normalizedForm.regionCode || (normalizedForm.paysCode ? getContinentAndRegionByCountry(normalizedForm.paysCode).regionCode : 'R1'),
      region: (normalizedForm.region && normalizedForm.region.trim()) || regions.find((r) => r.code === normalizedForm.regionCode)?.name || '',
      regionOrigine: (normalizedForm.region && normalizedForm.region.trim()) || regions.find((r) => r.code === normalizedForm.regionCode)?.name || '',
      prefecture: (normalizedForm.prefecture && normalizedForm.prefecture.trim()) || '',
      sousPrefecture: (normalizedForm.sousPrefecture && normalizedForm.sousPrefecture.trim()) || '',
      quartier: (normalizedForm.quartier && normalizedForm.quartier.trim()) || ''
    }

    setData((prev) => ({ ...prev, numeroH }))

    // Les fichiers activitePreuve/activiteDoc sont volumineux et facultatifs
    // → on ne les envoie pas lors de l'inscription pour ne pas alourdir le payload
    const activitePreuveBase64: string | null = null
    const activiteDocBase64: string | null = null

    // Upload photo vers ImageKit
    let photoUrl = normalizedForm.photoPreview || null
    try {
      if (normalizedForm.photo) {
        photoUrl = await uploadForRegistration(normalizedForm.photo, 'photos')
      }
    } catch (e) {
      console.warn('Upload photo échoué, fallback base64:', e)
    }

    const { activitePreuve: _p, activiteDoc: _d, photo: _photo, ...restForm } = normalizedForm
    const completeData = {
      ...restForm,
      ...inferred,
      numeroH,
      password: normalizedForm.password,
      confirmPassword: normalizedForm.confirmPassword,
      prenom: normalizedForm.prenom,
      nomFamille: effectiveFamille,
      email: normalizedForm.email?.trim() || '',
      religion: normalizedForm.religion?.trim() || '',
      handicap: normalizedForm.handicap || '',
      genre: normalizedForm.genre,
      photo: photoUrl,
      photoPreview: photoUrl,
      activitePreuve: activitePreuveBase64,
      activiteDoc: activiteDocBase64,
      lieu1: (normalizedForm.quartier && normalizedForm.quartier.trim()) || normalizedForm.lieu1 || ''
    }

    // Le compte n'existe que s'il est enregistré dans la base : jamais de
    // « faux » compte gardé seulement dans le téléphone si le serveur échoue.
    try {
      const result = await api.registerLiving(completeData)

      if (result.success) {
        const user = result.user || completeData
        localStorage.setItem('session_user', JSON.stringify({
          numeroH: user.numeroH || numeroH,
          userData: user,
          token: result.token || null,
          type: 'vivant',
          source: 'registration_written',
        }))
        if (result.token) localStorage.setItem('token', result.token)
        // NuméroH définitif : celui attribué par le serveur (numéro d'ordre suivant)
        showCredentialsReminder(user.numeroH || numeroH, data.password)
        navigate('/compte')
        return
      }

      // Échec : le compte a peut-être déjà été créé par une tentative précédente
      // → on essaie de connecter la personne avec ce qu'elle vient de saisir.
      const identifiant = data.email?.trim() || data.telephone?.trim() || ''
      const loginResult = identifiant
        ? await api.login(identifiant, data.password).catch((): null => null)
        : null
      if (loginResult?.success) {
        // NuméroH attribué par le serveur (pas celui calculé dans le téléphone)
        showCredentialsReminder(loginResult.user?.numeroH || numeroH, data.password)
        navigate('/compte')
      } else {
        alert(trHors(result.message || "L'inscription n'a pas pu être enregistrée. Réessayez."))
      }
    } catch (error) {
      console.error('Erreur enregistrement (écrit):', error)
      alert(tr("Erreur de connexion : votre compte n'a pas été créé. Vérifiez votre connexion internet et réessayez."))
    } finally {
      setLoading(false)
    }
  }

  // ── Déclencheurs progressifs ──────────────────────────────────────────────
  const ethnieFilled = !!(data.ethnie && (data.ethnie !== 'Autre' || data.ethnieAutre?.trim()))
  const familleFilled = !!(data.famille && (data.famille !== 'Autre' || data.familleAutre?.trim()))
  const activiteFilled = !!data.activite1.trim()
  const identiteOK = ethnieFilled && familleFilled && activiteFilled
  const coordonneesOK = !!(data.prenom && data.telephone)

  // Calcul indicateur d'étapes
  const totalSteps = 4
  const step1Done = !!data.dateNaissance
  const step2Done = step1Done && !!data.paysCode && !!(data.region?.trim()) && !!(data.prefecture?.trim()) && !!(data.sousPrefecture?.trim()) && !!(data.quartier?.trim())
  const step3Done = step2Done && identiteOK && coordonneesOK
  const step4Done = step3Done && !!data.email && !!data.password && data.password === data.confirmPassword && data.password.length >= 6
  const currentStep = step4Done ? 4 : step3Done ? 3 : step2Done ? 2 : 1

  const missingFields: string[] = []
  if (!data.dateNaissance) missingFields.push('Date de naissance')
  if (!data.paysCode) missingFields.push('Pays')
  if (!(data.region && data.region.trim())) missingFields.push(geoLabels.level1.label)
  if (!(data.prefecture && data.prefecture.trim())) missingFields.push(geoLabels.level2.label)
  if (!(data.sousPrefecture && data.sousPrefecture.trim())) missingFields.push(geoLabels.level3.label)
  if (!(data.quartier && data.quartier.trim())) missingFields.push(geoLabels.level4.label)
  if (!ethnieFilled) missingFields.push('Ethnie')
  if (!familleFilled) missingFields.push('Nom de famille')
  if (!activiteFilled) missingFields.push('Activité principale')
  if (!data.prenom) missingFields.push('Prénom')
  if (!data.telephone) missingFields.push('Téléphone')
  if (!data.email) missingFields.push('E-mail')
  if (!data.religion) missingFields.push('Religion')
  if (!data.password) missingFields.push('Mot de passe')
  if (!data.confirmPassword) missingFields.push(trHors('Confirmation du mot de passe'))
  if (!data.photo && !data.photoPreview) missingFields.push('Photo de profil')
  if (data.password && data.confirmPassword && data.password !== data.confirmPassword) {
    missingFields.push('Les mots de passe ne correspondent pas')
  }
  if (data.password && data.password.length < 6) {
    missingFields.push(trHors('Le mot de passe doit contenir au moins 6 caractères'))
  }
  const isDisabled = missingFields.length > 0

  // Labels des étapes
  const stepLabels = ['Identité', 'Localisation', 'Profil', 'Sécurité']

  return (
    <div className="stack">
      <button onClick={() => navigate('/vivant')} className="inline-flex items-center gap-2 text-gray-500 hover:text-gray-700 transition-colors text-sm font-medium w-fit bg-transparent border-none cursor-pointer p-0">
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
        </svg>
        {tr("Retour")}
      </button>
      <h2>{tr("Inscription par écrit")}</h2>

      {/* ── Barre de progression ── */}
      <div className="mb-4">
        <div className="flex items-center justify-between text-xs font-medium text-gray-600 mb-1">
          <span>{tr("Étape")}{" "}{currentStep}{" "}{tr("sur")}{" "}{totalSteps}</span>
          <span className="text-blue-600 font-semibold">{stepLabels[currentStep - 1]}</span>
        </div>
        <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
          <div
            className="h-2 bg-blue-500 transition-all duration-500"
            style={{ width: `${(currentStep / totalSteps) * 100}%` }}
          />
        </div>
        <div className="flex justify-between mt-1 text-[10px] text-gray-500">
          {stepLabels.map((label, i) => (
            <span key={label} className={currentStep > i ? 'text-blue-600 font-semibold' : ''}>
              {currentStep > i ? '✓ ' : ''}{tr(label)}
            </span>
          ))}
        </div>
      </div>

      <div className="card" style={{ maxWidth: '32rem', width: '100%' }}>

        {/* ══ SECTION 1 – Toujours visible : Date de naissance + Genre ══ */}
        <div className="row">
          <div className="col-6">
            <div className="field">
              <label>{tr("Date de naissance *")}</label>
              <input
                type="text"
                inputMode="numeric"
                placeholder={tr("JJ/MM/AAAA")}
                maxLength={10}
                value={data.dateNaissance
                  ? (() => {
                      const [y, m, d] = data.dateNaissance.split('-')
                      return d && m && y ? `${d}/${m}/${y}` : data.dateNaissance
                    })()
                  : ''}
                onChange={(e) => {
                  // Auto-formatage : insère les / automatiquement
                  let raw = e.target.value.replace(/\D/g, '')
                  if (raw.length > 8) raw = raw.slice(0, 8)
                  let formatted = raw
                  if (raw.length > 4) formatted = raw.slice(0, 2) + '/' + raw.slice(2, 4) + '/' + raw.slice(4)
                  else if (raw.length > 2) formatted = raw.slice(0, 2) + '/' + raw.slice(2)

                  // Convertir en YYYY-MM-DD pour le backend dès que la date est complète
                  if (raw.length === 8) {
                    const dd = raw.slice(0, 2)
                    const mm = raw.slice(2, 4)
                    const yyyy = raw.slice(4, 8)
                    const iso = `${yyyy}-${mm}-${dd}`
                    const generation = calculateGeneration(iso)
                    setData((prev) => ({ ...prev, dateNaissance: iso, generation }))
                    setValidationErrors((prev) => {
                      const next = new Set(prev)
                      next.delete('dateNaissance')
                      return next
                    })
                  } else {
                    // Date incomplète — stocker le texte en cours tel quel
                    setData((prev) => ({ ...prev, dateNaissance: formatted, generation: '' }))
                  }
                }}
                required
                className={getFieldClassName('dateNaissance', !!data.dateNaissance && data.dateNaissance.includes('-'))}
              />
            </div>
          </div>
          <div className="col-6">
            <div className="field">
              <label>{tr("Genre *")}</label>
              <div className="flex flex-wrap gap-3">
                {[
                  { val: 'HOMME', label: '👨 Homme' },
                  { val: 'FEMME', label: '👩 Femme' },
                ].map(({ val, label }) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setData((prev) => ({ ...prev, genre: val }))}
                    className={`flex-1 py-2 px-3 rounded-lg border-2 text-sm font-medium transition-all ${
                      data.genre === val
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-gray-200 bg-white text-gray-600 hover:border-gray-400'
                    }`}
                  >
                    {tr(label)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ══ SECTION 2 – Champ Pays (unifié) : contient Pays + Région + Préfecture + Sous-préfecture + Quartier ══ */}
        {data.dateNaissance && (
          <div className="field" style={{ animation: 'fadeInDown 0.3s ease' }} onBlur={handlePaysSectionBlur}>
            <label>{tr("Pays *")}</label>
            {paysComplete && !paysSectionExpanded ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => setPaysSectionExpanded(true)}
                onKeyDown={(e) => e.key === 'Enter' && setPaysSectionExpanded(true)}
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg bg-white cursor-pointer hover:border-blue-400 hover:bg-blue-50/30 flex items-center justify-between transition-colors"
              >
                <span className="text-gray-800">{paysSummary}</span>
                <span className="text-gray-400 text-sm">▼</span>
              </div>
            ) : (
              <div className="space-y-3 p-4 border-2 border-gray-300 rounded-lg bg-white">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{tr("Pays")}</label>
                  <select
                    value={data.continentCode && data.paysCode ? `${data.continentCode}_${data.paysCode}` : ''}
                    onChange={(e) => {
                      const [selectedContinentCode, selectedPaysCode] = e.target.value ? e.target.value.split('_') : ['', '']
                      const selectedCountry = countries.find((c) => c.code === selectedPaysCode && c.continentCode === selectedContinentCode)
                      const firstRegion = selectedCountry?.children?.[0]
                      setData((prev) => ({
                        ...prev,
                        pays: selectedCountry?.name || '',
                        paysCode: selectedPaysCode,
                        continentCode: selectedContinentCode,
                        continent: selectedCountry ? '' : prev.continent,
                        region: '',
                        regionCode: firstRegion?.code || '',
                        prefecture: '',
                        prefectureCode: '',
                        sousPrefecture: '',
                        quartier: ''
                      }))
                      if (e.target.value) setValidationErrors((prev) => { const n = new Set(prev); n.delete('paysCode'); return n })
                    }}
                    required
                    className={getFieldClassName('paysCode', !!data.paysCode)}
                  >
                    <option value="">{tr("— Choisir un pays —")}</option>
                    {countries.map((c) => (
                      <option key={`${c.continentCode}_${c.code}`} value={`${c.continentCode}_${c.code}`}>{tr(c.name)}</option>
                    ))}
                  </select>
                </div>
                {data.paysCode && (
                  <>
                    {/* Niveau 1 : grande zone (label selon le pays) */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{geoLabels.level1.label} *</label>
                      <input
                        type="text"
                        value={data.region}
                        onChange={(e) => {
                          const v = e.target.value
                          const matched = regions.find((r) => r.name.toLowerCase() === v.trim().toLowerCase())
                          setData((prev) => ({ ...prev, region: v, regionCode: matched?.code || '' }))
                          if (v.trim()) setValidationErrors((prev) => { const n = new Set(prev); n.delete('region'); return n })
                        }}
                        list="region-list"
                        placeholder={geoLabels.level1.placeholder}
                        className={getFieldClassName('region', !!(data.region?.trim()))}
                      />
                      <datalist id="region-list">{regions.map((r) => <option key={r.code} value={r.name} />)}</datalist>
                    </div>
                    {/* Niveau 2 : zone intermédiaire (label selon le pays) */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{geoLabels.level2.label} *</label>
                      <input
                        type="text"
                        value={data.prefecture}
                        onChange={(e) => {
                          const v = e.target.value
                          const matched = prefectures.find((p) => p.name.toLowerCase() === v.trim().toLowerCase())
                          setData((prev) => ({ ...prev, prefecture: v, prefectureCode: matched?.code || '' }))
                          if (v.trim()) setValidationErrors((prev) => { const n = new Set(prev); n.delete('prefecture'); return n })
                        }}
                        list="prefecture-list"
                        placeholder={geoLabels.level2.placeholder}
                        className={getFieldClassName('prefecture', !!(data.prefecture?.trim()))}
                      />
                      <datalist id="prefecture-list">
                        {prefectures.map((p) => (
                          <option key={p.code} value={p.name} />
                        ))}
                      </datalist>
                    </div>
                    {/* Niveau 3 : commune / ville (label selon le pays) */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{geoLabels.level3.label} *</label>
                      <input
                        type="text"
                        value={data.sousPrefecture}
                        onChange={(e) => {
                          const v = e.target.value
                          setData((prev) => ({ ...prev, sousPrefecture: v }))
                          if (v.trim()) setValidationErrors((prev) => { const n = new Set(prev); n.delete('sousPrefecture'); return n })
                        }}
                        placeholder={geoLabels.level3.placeholder}
                        className={getFieldClassName('sousPrefecture', !!(data.sousPrefecture?.trim()))}
                      />
                    </div>
                    {/* Niveau 4 : quartier / village (label selon le pays) */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{geoLabels.level4.label} *</label>
                      <input
                        type="text"
                        value={data.quartier}
                        onChange={(e) => {
                          const v = e.target.value
                          setData((prev) => ({ ...prev, quartier: v }))
                          if (v.trim()) setValidationErrors((prev) => { const n = new Set(prev); n.delete('quartier'); return n })
                        }}
                        placeholder={geoLabels.level4.placeholder}
                        className={getFieldClassName('quartier', !!(data.quartier?.trim()))}
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ══ SECTION 5 – Après le pays : Activité principale ══ */}
        {data.paysCode && (
          <div className="row" style={{ animation: 'fadeInDown 0.3s ease' }}>
            <div className="col-12">
              <div className="field">
                <label>{tr("Activité principale *")}</label>
                <ActiviteChoix
                  value={data.activite1}
                  onChange={(v) => {
                    setData((prev) => ({ ...prev, activite1: v }))
                    if (v.trim()) {
                      setValidationErrors((prev) => {
                        const next = new Set(prev)
                        next.delete('activite1')
                        return next
                      })
                    }
                  }}
                  placeholder={tr("— Choisir une activité —")}
                  className={getFieldClassName('activite1', !!data.activite1.trim())}
                />

              </div>
            </div>
          </div>
        )}

        {/* ══ SECTION 6 – Après le pays : Ethnie + Famille (saisie libre avec suggestions) ══ */}
        {data.paysCode && (
          <div className="row" style={{ animation: 'fadeInDown 0.3s ease' }}>
            <div className="col-6">
              <div className="field">
                <label>{tr("Ethnie *")}</label>
                <input
                  type="text"
                  value={data.ethnie === 'Autre' ? (data.ethnieAutre || '') : data.ethnie}
                  onChange={(e) => {
                    const v = e.target.value
                    const fromList = ETHNIES.includes(v)
                    setData((prev) => ({
                      ...prev,
                      ethnie: fromList ? v : 'Autre',
                      ethnieAutre: fromList ? '' : v
                    }))
                    if (v.trim()) {
                      setValidationErrors((prev) => {
                        const next = new Set(prev)
                        next.delete('ethnie')
                        return next
                      })
                    }
                  }}
                  list="ethnie-list"
                  placeholder={tr("Ex. Soninké, Peuls, Malinkés...")}
                  className={getFieldClassName('ethnie', ethnieFilled)}
                />
                <datalist id="ethnie-list">
                  {ETHNIES.map((e) => (
                    <option key={e} value={e} />
                  ))}
                </datalist>
                {ethnieFilled && (
                  <small className="text-green-600 block mt-1">✓ {data.ethnie === 'Autre' ? data.ethnieAutre : data.ethnie}</small>
                )}
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Famille (Nom) *")}</label>
                <input
                  type="text"
                  value={data.famille === 'Autre' ? (data.familleAutre || '') : data.famille}
                  onChange={(e) => {
                    const v = e.target.value
                    const fromList = FAMILLES.includes(v)
                    setData((prev) => ({
                      ...prev,
                      famille: fromList ? v : 'Autre',
                      familleAutre: fromList ? '' : v
                    }))
                    if (v.trim()) {
                      setValidationErrors((prev) => {
                        const next = new Set(prev)
                        next.delete('famille')
                        return next
                      })
                    }
                  }}
                  list="famille-list"
                  placeholder={tr("Ex. Keita, Diallo, Barry...")}
                  className={getFieldClassName('famille', familleFilled)}
                />
                <datalist id="famille-list">
                  {FAMILLES.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
                {familleFilled && (
                  <small className="text-green-600 block mt-1">✓ {data.famille === 'Autre' ? data.familleAutre : data.famille}</small>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ══ SECTION 7 – Après ethnie + famille : Prénom + Téléphone ══ */}
        {identiteOK && (
          <div className="row" style={{ animation: 'fadeInDown 0.3s ease' }}>
            <div className="col-6">
              <div className="field">
                <label>{tr("Prénom *")}</label>
                <input
                  value={data.prenom}
                  onChange={(e) => {
                    setData((prev) => ({ ...prev, prenom: e.target.value }))
                    if (e.target.value.trim()) {
                      setValidationErrors((prev) => {
                        const next = new Set(prev)
                        next.delete('prenom')
                        return next
                      })
                    }
                  }}
                  placeholder={tr("Prénom")}
                  required
                  className={getFieldClassName('prenom', !!data.prenom)}
                />
              </div>
            </div>
            <div className="col-6">
              <div className="field">
                <label>{tr("Téléphone *")}</label>
                <input
                  value={data.telephone}
                  onChange={(e) => {
                    setData((prev) => ({ ...prev, telephone: e.target.value }))
                    if (e.target.value.trim()) {
                      setValidationErrors((prev) => {
                        const next = new Set(prev)
                        next.delete('telephone')
                        return next
                      })
                    }
                  }}
                  placeholder={tr("Téléphone")}
                  required
                  className={getFieldClassName('telephone', !!data.telephone)}
                />
              </div>
            </div>
          </div>
        )}

        {/* NuméroH père/mère : ajout possible depuis l'identité ou l'arbre après inscription */}

        {/* ══ SECTION 9 – Après prénom + téléphone : Email + Religion + Handicap ══ */}
        {coordonneesOK && (
          <>
            <div className="row" style={{ animation: 'fadeInDown 0.3s ease' }}>
              <div className="col-6">
                <div className="field">
                  <label>{tr("E-mail *")}</label>
                  <input
                    type="email"
                    value={data.email}
                    onChange={(e) => {
                      setData((prev) => ({ ...prev, email: e.target.value }))
                      if (e.target.value.trim()) {
                        setValidationErrors((prev) => {
                          const next = new Set(prev)
                          next.delete('email')
                          return next
                        })
                      }
                    }}
                    placeholder={tr("Email")}
                    required
                    className={getFieldClassName('email', !!data.email)}
                  />
                </div>
              </div>
              <div className="col-6">
                <div className="field">
                  <label>{tr("Religion *")}</label>
                  <input
                    value={data.religion}
                    onChange={(e) => {
                      setData((prev) => ({ ...prev, religion: e.target.value }))
                      if (e.target.value.trim()) {
                        setValidationErrors((prev) => {
                          const next = new Set(prev)
                          next.delete('religion')
                          return next
                        })
                      }
                    }}
                    placeholder={tr("Religion")}
                    className={getFieldClassName('religion', !!data.religion)}
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {/* ══ SECTION 10 – Après email : Mot de passe + Photo ══ */}
        {!!data.email && (
          <>
            <div className="row" style={{ animation: 'fadeInDown 0.3s ease' }}>
              <div className="col-6">
                <div className="field">
                  <label>{tr("Mot de passe *")}</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={data.password}
                      onChange={(e) => {
                        setData((prev) => ({ ...prev, password: e.target.value }))
                        if (e.target.value && e.target.value.length >= 6) {
                          setValidationErrors((prev) => {
                            const next = new Set(prev)
                            next.delete('password')
                            return next
                          })
                        }
                      }}
                      placeholder={tr("Mot de passe")}
                      minLength={6}
                      required
                      className={getFieldClassName('password', !!data.password && data.password.length >= 6)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? tr("Masquer") : tr("Afficher")}
                      style={{ border: '1px solid #d1d5db', borderRadius: '999px', padding: '0.4rem 0.7rem', background: 'white', cursor: 'pointer', fontSize: '1.1rem' }}
                    >
                      {showPassword ? '🙈' : '👁️'}
                    </button>
                  </div>
                  {data.password && data.password.length < 6 && (
                    <small className="error">{tr("Au moins 6 caractères requis")}</small>
                  )}
                </div>
              </div>
              {data.password && (
                <div className="col-6">
                  <div className="field">
                    <label>{tr("Confirmer le mot de passe *")}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={data.confirmPassword}
                        onChange={(e) => {
                          setData((prev) => ({ ...prev, confirmPassword: e.target.value }))
                          if (e.target.value && data.password === e.target.value && e.target.value.length >= 6) {
                            setValidationErrors((prev) => {
                              const next = new Set(prev)
                              next.delete('confirmPassword')
                              return next
                            })
                          }
                        }}
                        placeholder={tr("Confirmer")}
                        minLength={6}
                        required
                        className={getFieldClassName('confirmPassword', !!data.confirmPassword && data.password === data.confirmPassword && data.password.length >= 6)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? tr("Masquer") : tr("Afficher")}
                        style={{ border: '1px solid #d1d5db', borderRadius: '999px', padding: '0.4rem 0.7rem', background: 'white', cursor: 'pointer', fontSize: '1.1rem' }}
                      >
                        {showConfirmPassword ? '🙈' : '👁️'}
                      </button>
                    </div>
                    {data.confirmPassword && data.password !== data.confirmPassword && (
                      <small className="error">{tr("Les mots de passe ne correspondent pas")}</small>
                    )}
                    {data.confirmPassword && data.password === data.confirmPassword && data.password.length >= 6 && (
                      <small className="success">{tr("✓ Les mots de passe correspondent")}</small>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="row">
              <div className="col-12">
                <div className="field">
                  <label>{tr("Photo de profil *")}</label>
                  <div className={`photo-upload-section${validationErrors.has('photo') ? ' border-2 border-red-500 rounded-lg p-1' : ''}`}>
                    {photoARecadrer && (
                      <RecadrerPhoto
                        fichier={photoARecadrer}
                        taille={512}
                        onAnnuler={() => setPhotoARecadrer(null)}
                        onValider={(fichier, apercu) => {
                          setData((prev) => ({ ...prev, photo: fichier, photoPreview: apercu }))
                          setPhotoARecadrer(null)
                        }}
                      />
                    )}
                    {data.photoPreview ? (
                      <div className="photo-preview">
                        <img src={data.photoPreview} alt={tr("Aperçu de la photo")} className="preview-image" />
                        <div className="photo-actions">
                          <button type="button" className="btn-small secondary" onClick={removePhoto}>
                            {tr("Supprimer")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="photo-upload-area">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoChange}
                          id="photo-upload-written"
                          style={{ display: 'none' }}
                        />
                        <label htmlFor="photo-upload-written" className="upload-button">
                          <span className="upload-icon" style={{ fontSize: '2.5rem', lineHeight: 1 }}>📷</span>
                          <span style={{ fontWeight: 600 }}>{tr("Photo de profil")}</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="actions">
              <button
                className={`btn ${isDisabled ? 'disabled' : ''}`}
                onClick={handleSubmit}
                disabled={isDisabled || loading}
                style={{ opacity: isDisabled || loading ? 0.6 : 1, cursor: isDisabled || loading ? 'not-allowed' : 'pointer' }}
              >
                {isDisabled
                  ? tr("Remplir les champs obligatoires")
                  : loading
                  ? tr("Envoi en cours…")
                  : tr("✅ Envoyer")}
              </button>
            </div>
          </>
        )}

      </div>
    </div>
  )
}

