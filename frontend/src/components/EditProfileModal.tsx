import { trHors } from "../i18n/traduction";
import { apercuFichier, photoEnregistree } from "../utils/apercuFichier";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import RecadrerPhoto from "./RecadrerPhoto";
import { config } from "../config/api";
import { getPhotoUrl } from "../utils/auth";
import { getAllLocationsForGroups, getAllCountries, getRegionsByCountry } from "../utils/worldGeography";
import { ETHNIES, FAMILLES } from "../utils/constants";
import { calculateGeneration, genererNumeroH } from "../utils/numeroHIdentite";
import { compressImage } from "../utils/compressImage";
import ActiviteChoix from "./ActiviteChoix";

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  photo?: string;
  email?: string;
  telephone?: string;
  tel1?: string;
  genre?: string;
  dateNaissance?: string;
  age?: number;
  generation?: string;
  ethnie?: string;
  region?: string;
  /** Nom de la région en base (le formulaire lit « region ») */
  regionOrigine?: string;
  pays?: string;
  nationalite?: string;
  religion?: string;
   handicap?: string;
  prenomPere?: string;
  nomFamillePere?: string;
  numeroHPere?: string;
  prenomMere?: string;
  nomFamilleMere?: string;
  numeroHMere?: string;
  activite1?: string;
  activite2?: string;
  activite3?: string;
  specialite?: string;
  statutMatrimonial?: string;
  preuve?: string;
  lieu1?: string;
  lieu2?: string;
  lieu3?: string;
  prefecture?: string;
  sousPrefecture?: string;
  vitrinePhoto1?: string;
  vitrinePhoto2?: string;
  vitrineVideo?: string;
  /** Langues parlées, séparées par « ; » */
  languesAutre?: string;
  [key: string]: unknown;
}

interface EditProfileModalProps {
  open: boolean;
  onClose: () => void;
  userData: UserData | null;
  onUpdate: (updatedData: UserData) => void;
}

// Champ d'identité (date de naissance, génération, ethnie, région, pays) : ils forment
// le NuméroH, donc ne se modifient plus une fois saisis — mais un champ resté vide
// doit pouvoir être rempli.
function ChampIdentite({ label, type, value, verrouille, onChange, list }: {
  label: string; type: string; value: string; verrouille: boolean; onChange: (v: string) => void; list?: string;
}) {
  const { tr } = useTraduction()
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {tr(label)} {verrouille ? tr("(non modifiable)") : <span className="text-xs text-amber-600 font-normal">{tr("(à renseigner — non modifiable ensuite)")}</span>}
      </label>
      <input
        type={type}
        value={value}
        readOnly={verrouille}
        list={verrouille ? undefined : list}
        onChange={(e) => onChange(e.target.value)}
        className={verrouille
          ? "w-full px-3 py-2 border border-gray-200 bg-gray-100 rounded-lg text-gray-500 cursor-not-allowed"
          : "w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"}
      />
    </div>
  );
}

export default function EditProfileModal({
  open,
  onClose,
  userData,
  onUpdate,
}: EditProfileModalProps) {
  const { tr } = useTraduction()
  const [formData, setFormData] = useState<UserData | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  // Photo enregistrée qui ne se charge plus (ancien fichier perdu par le serveur)
  const [photoCassee, setPhotoCassee] = useState(false);
  const [vitrinePhoto1File, setVitrinePhoto1File] = useState<File | null>(null);
  const [vitrinePhoto1Preview, setVitrinePhoto1Preview] = useState<string | null>(null);
  const [vitrinePhoto2File, setVitrinePhoto2File] = useState<File | null>(null);
  const [vitrinePhoto2Preview, setVitrinePhoto2Preview] = useState<string | null>(null);
  const [vitrineVideoFile, setVitrineVideoFile] = useState<File | null>(null);
  const [vitrineVideoPreview, setVitrineVideoPreview] = useState<string | null>(null);
  const [vitrineVideoError, setVitrineVideoError] = useState<string | null>(null);
  const [preuveFile, setPreuveFile] = useState<File | null>(null);
  // Compte provisoire (TMP-…, créé avec téléphone + mot de passe) : cette même page
  // demande aussi les champs qui fabriquent le NuméroH, puis l'attribue.
  const provisoire = Boolean(userData?.numeroH?.startsWith("TMP-"));
  // Pays pas encore renseigné : même choix dans la liste des pays que pour un
  // compte provisoire (ses salles Pays et Continent dans Terre ADAM en dépendent)
  const choixPays = provisoire || !userData?.pays;
  const [geo, setGeo] = useState({ paysCode: "", continentCode: "", regionCode: "" });
  const modalRef = useRef<HTMLDivElement>(null);
  const countries = useMemo(
    () => getAllCountries().slice().sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" })),
    []
  );
  const regions = useMemo(
    () => (geo.paysCode ? getRegionsByCountry(geo.paysCode, geo.continentCode) : []),
    [geo.paysCode, geo.continentCode]
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changer d'e-mail demande le mot de passe (sinon une session volée suffisait
  // pour mettre son propre e-mail puis récupérer le compte)
  const [motDePasseEmail, setMotDePasseEmail] = useState("");
  // Message vert de réussite (null = rien à afficher)
  const [success, setSuccess] = useState<string | null>(null);
  // Enregistré, mais un détail n'a pas pu l'être : message orange, jamais rouge
  const [avertissement, setAvertissement] = useState<string | null>(null);
  // NuméroH déjà attribué pendant cette ouverture : un nouvel essai ne le redemande pas
  const profilAttribue = useRef<UserData | null>(null);
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preuveInputRef = useRef<HTMLInputElement>(null);
  const vitrinePhoto1InputRef = useRef<HTMLInputElement>(null);
  const vitrinePhoto2InputRef = useRef<HTMLInputElement>(null);
  const vitrineVideoInputRef = useRef<HTMLInputElement>(null);
  const allQuartiers = useMemo(() => getAllLocationsForGroups('quartier'), []);
  const allSousPrefectures = useMemo(() => getAllLocationsForGroups('sous_prefecture'), []);
  const allPrefectures = useMemo(() => getAllLocationsForGroups('prefecture'), []);

  // Le formulaire se remplit à l'ouverture seulement : la mise à jour du profil
  // pendant l'enregistrement ne doit pas effacer le message de réussite.
  const initialise = useRef(false);
  useEffect(() => {
    if (!open) { initialise.current = false; return; }
    if (userData && !initialise.current) {
      initialise.current = true;
      // Valeurs de remplissage de l'inscription rapide : on présente des champs vides
      const brut = userData.numeroH?.startsWith("TMP-");
      setFormData({
        ...userData,
        ...(brut ? {
          prenom: userData.prenom === "Nouveau" ? "" : userData.prenom,
          nomFamille: userData.nomFamille === "membre" ? "" : userData.nomFamille,
          genre: userData.genre === "AUTRE" ? "" : userData.genre,
        } : {}),
      });
      setGeo({ paysCode: "", continentCode: "", regionCode: "" });
      setPhotoPreview(getPhotoUrl(userData.photo));
      setPhotoCassee(false);
      setPhotoFile(null);
      setVitrinePhoto1File(null);
      setVitrinePhoto1Preview(userData.vitrinePhoto1 ? getPhotoUrl(userData.vitrinePhoto1) : null);
      setVitrinePhoto2File(null);
      setVitrinePhoto2Preview(userData.vitrinePhoto2 ? getPhotoUrl(userData.vitrinePhoto2) : null);
      setVitrineVideoFile(null);
      setVitrineVideoPreview(null);
      setVitrineVideoError(null);
      setError(null);
      setSuccess(null);
      setAvertissement(null);
      profilAttribue.current = null;
    }
  }, [open, userData]);

  const handleInputChange = (field: string, value: unknown) => {
    if (formData) {
      setFormData({ ...formData, [field]: value });
    }
  };

  // Photo choisie → d'abord le recadrage dans le cercle, puis l'aperçu
  const [photoARecadrer, setPhotoARecadrer] = useState<File | null>(null);
  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) setPhotoARecadrer(file);
  };

  const handleVitrinePhotoChange = (slot: 1 | 2) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (slot === 1) { setVitrinePhoto1File(file); setVitrinePhoto1Preview(url); }
    else { setVitrinePhoto2File(file); setVitrinePhoto2Preview(url); }
  };

  const handleVitrineVideoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      if (probe.duration > 5.5) {
        setVitrineVideoError(trHors("Cette vidéo dure {n}s — elle doit durer 5 secondes maximum.", { n: probe.duration.toFixed(1) }));
        URL.revokeObjectURL(url);
        return;
      }
      setVitrineVideoError(null);
      setVitrineVideoFile(file);
      setVitrineVideoPreview(url);
    };
    probe.src = url;
  };

  // Fonction pour appeler l'API (essaie URL directe, puis proxy Vite)
  // Une coupure réseau (fréquente sur mobile) → on réessaie une fois.
  const apiFetch = async (path: string, options: RequestInit): Promise<Response> => {
    const directUrl = `${config.API_BASE_URL || "http://localhost:5002/api"}${path}`;
    try {
      return await fetch(directUrl, options);
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
      const retryUrl = directUrl.startsWith("/api") ? directUrl : `/api${path}`;
      try {
        return await fetch(retryUrl, options);
      } catch {
        return fetch(directUrl, options);
      }
    }
  };

  const emailChange = !!formData
    && (formData.email || "").trim().toLowerCase() !== (userData?.email || "").trim().toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData) return;
    if (emailChange && !motDePasseEmail) {
      setError(tr("Saisissez votre mot de passe pour changer d'adresse e-mail."));
      return;
    }

    setLoading(true);
    setError(null);
    setAvertissement(null);
    // Profil enregistré avant une éventuelle erreur sur une étape secondaire
    let completedUser: UserData | null = profilAttribue.current;
    let numeroH = completedUser?.numeroH || formData.numeroH;

    try {
      // Récupérer le token (stocké séparément OU dans session_user)
      let token = localStorage.getItem("token");
      if (!token) {
        try {
          const session = JSON.parse(localStorage.getItem("session_user") || "{}");
          token = session.token || null;
        } catch { /* ignore */ }
      }

      // 0. Compte provisoire : attribuer d'abord le vrai NuméroH (enregistré en base),
      // puis la suite (photo, vitrine…) se fait avec ce NuméroH.
      if (provisoire && completedUser) {
        // Déjà fait au premier essai : on reprend avec le vrai NuméroH
        token = localStorage.getItem("token") || token;
      } else if (provisoire) {
        const manque = [
          !formData.prenom?.trim() && "Prénom",
          !formData.nomFamille?.trim() && "Nom de famille",
          !formData.dateNaissance && "Date de naissance",
          !geo.paysCode && "Pays",
          !formData.region?.trim() && "Région",
          !formData.ethnie?.trim() && "Ethnie",
        ].filter(Boolean);
        if (manque.length) throw new Error(trHors("À remplir pour recevoir votre NuméroH : {champs}.", { champs: manque.map((x) => trHors(x)).join(", ") }));
        const nouveauNumeroH = await genererNumeroH({
          dateNaissance: formData.dateNaissance!,
          paysCode: geo.paysCode,
          continentCode: geo.continentCode,
          regionCode: geo.regionCode,
          ethnie: formData.ethnie!.trim(),
          famille: formData.nomFamille.trim(),
        });
        // Champs du profil envoyés avec l'identité (jamais le téléphone de connexion)
        const profil: Record<string, unknown> = {};
        for (const k of ["genre", "pays", "nationalite", "religion", "handicap", "activite1", "activite2", "activite3",
          "specialite", "statutMatrimonial", "lieu1", "lieu2", "lieu3", "prefecture", "sousPrefecture", "numeroHPere",
          "numeroHMere", "languesAutre", "dateNaissance"]) {
          if (formData[k]) profil[k] = formData[k];
        }
        const res = await apiFetch("/auth/complete-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({
            ...profil,
            numeroH: nouveauNumeroH,
            prenom: formData.prenom.trim(),
            nomFamille: formData.nomFamille.trim(),
            ethnie: formData.ethnie!.trim(),
            region: formData.region!.trim(),
            regionOrigine: formData.region!.trim(),
            generation: calculateGeneration(formData.dateNaissance!),
            email: formData.email?.trim() || "",
          }),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok || !result.success) throw new Error(trHors(result.message || "Erreur lors de la mise à jour du profil."));
        numeroH = result.user.numeroH;
        token = result.token;
        completedUser = result.user;
        profilAttribue.current = result.user;
        localStorage.setItem("token", result.token);
        localStorage.setItem("session_user", JSON.stringify({ numeroH, userData: result.user, token: result.token, type: "vivant", source: "profile_completed" }));
      }

      // Variables locales pour suivre photo et vidéo uploadées
      let uploadedPhotoUrl: string | undefined = formData.photo;

      // 1. Mettre à jour la photo si une nouvelle a été choisie
      if (photoFile) {
        const photoFormData = new FormData();
        photoFormData.append("photo", await compressImage(photoFile, 1024, 0.82));
        photoFormData.append("numeroH", numeroH);

        const photoResponse = await apiFetch("/auth/profile/photo", {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: photoFormData,
        });

        if (!photoResponse.ok) {
          const photoError = await photoResponse.json().catch(() => ({}));
          throw new Error(trHors(photoError.message || "Erreur lors de l'upload de la photo"));
        }

        const photoData = await photoResponse.json();
        uploadedPhotoUrl = photoData.photoUrl || (photoData.user && photoData.user.photo) || uploadedPhotoUrl;
      }

      // 2bis. Vitrine du profil (badge) : 2 photos + 1 courte vidéo
      let uploadedVitrinePhoto1Url: string | undefined = formData.vitrinePhoto1;
      let uploadedVitrinePhoto2Url: string | undefined = formData.vitrinePhoto2;
      let uploadedVitrineVideoUrl: string | undefined = formData.vitrineVideo;

      if (vitrinePhoto1File) {
        const fd = new FormData();
        fd.append("photo", await compressImage(vitrinePhoto1File, 1024, 0.82));
        fd.append("numeroH", numeroH);
        const r = await apiFetch("/auth/profile/vitrine-photo1", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(trHors(d.message || "Une photo de la vitrine n'a pas pu être enregistrée. Réessayez."));
        uploadedVitrinePhoto1Url = d.photoUrl || uploadedVitrinePhoto1Url;
      }
      if (vitrinePhoto2File) {
        const fd = new FormData();
        fd.append("photo", await compressImage(vitrinePhoto2File, 1024, 0.82));
        fd.append("numeroH", numeroH);
        const r = await apiFetch("/auth/profile/vitrine-photo2", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(trHors(d.message || "Une photo de la vitrine n'a pas pu être enregistrée. Réessayez."));
        uploadedVitrinePhoto2Url = d.photoUrl || uploadedVitrinePhoto2Url;
      }
      if (vitrineVideoFile) {
        const fd = new FormData();
        fd.append("video", vitrineVideoFile);
        fd.append("numeroH", numeroH);
        const r = await apiFetch("/auth/profile/vitrine-video", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(trHors(d.message || "La vidéo de la vitrine n'a pas pu être enregistrée. Réessayez."));
        uploadedVitrineVideoUrl = d.videoUrl || uploadedVitrineVideoUrl;
      }

      // 3. Mettre à jour les informations textuelles — seulement si l'une
      // d'elles a changé : un profil mis à jour avec la seule photo est valide.
      const textFields = {
        numeroH,
        prenom: formData.prenom,
        nomFamille: formData.nomFamille,
        email: formData.email,
        telephone: formData.telephone || formData.tel1,
        tel1: formData.telephone || formData.tel1,
        genre: formData.genre,
        dateNaissance: formData.dateNaissance,
        // Compte provisoire : la génération vient d'être calculée par le serveur
        // depuis la date de naissance — jamais la valeur d'attente « G1 » du compte TMP-…
        generation: completedUser?.generation || formData.generation,
        ethnie: formData.ethnie,
        region: formData.region,
        pays: formData.pays,
        nationalite: formData.nationalite,
        religion: formData.religion,
        activite1: formData.activite1,
        activite2: formData.activite2,
        activite3: formData.activite3,
        specialite: formData.specialite,
        statutMatrimonial: formData.statutMatrimonial,
        lieu1: formData.lieu1,
        lieu2: formData.lieu2,
        lieu3: formData.lieu3,
        prefecture: formData.prefecture,
        sousPrefecture: formData.sousPrefecture,
        numeroHPere: formData.numeroHPere,
        numeroHMere: formData.numeroHMere,
        languesAutre: formData.languesAutre,
        handicap: formData.handicap,
      };
      // Après attribution du NuméroH, on compare au profil tel qu'il vient d'être enregistré
      const reference: UserData | null = completedUser || userData;
      const originalTel = reference?.telephone || reference?.tel1;
      const textChanged = Object.entries(textFields).some(([k, v]) => {
        const before = k === "telephone" || k === "tel1" ? originalTel : reference?.[k];
        return (v ?? "") !== (before ?? "");
      });

      let serverUser: Partial<UserData> = completedUser || {};
      // Champs que le serveur n'a pas pu enregistrer (aucune colonne en base)
      let champsIgnores: string[] = [];
      if (textChanged || preuveFile) {
        const preuve = preuveFile
          ? await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = (ev) => resolve(ev.target?.result as string);
              reader.readAsDataURL(preuveFile);
            })
          : undefined;
        const response = await apiFetch("/auth/profile", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ ...textFields, ...(preuve ? { preuve } : {}), ...(emailChange ? { motDePasseActuel: motDePasseEmail } : {}) }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            trHors((data && data.message) ||
              (photoFile ? "La photo est enregistrée, mais les autres informations n'ont pas pu l'être." : "Erreur lors de la mise à jour du profil"))
          );
        }
        serverUser = (data && data.user) ? data.user : {};
        champsIgnores = Array.isArray(data?.champsIgnores) ? data.champsIgnores : [];
      }

      // 4. Construire l'utilisateur final — uniquement à partir de ce que le
      // serveur a enregistré (jamais le formulaire brut : un champ refusé ou
      // ignoré par le serveur ne doit pas paraître enregistré)
      // Le profil d'avant (toujours présent : la fenêtre s'ouvre avec lui) complété
      // par ce que le serveur a enregistré
      const base: UserData = { ...reference!, ...serverUser };
      const updatedUser: UserData = {
        ...base,
        // Le formulaire lit « region » / « telephone » ; la base les nomme regionOrigine / tel1
        region: base.regionOrigine ?? base.region,
        telephone: base.tel1 ?? base.telephone,
        photo: uploadedPhotoUrl || base.photo,
        vitrinePhoto1: uploadedVitrinePhoto1Url || base.vitrinePhoto1,
        vitrinePhoto2: uploadedVitrinePhoto2Url || base.vitrinePhoto2,
        vitrineVideo: uploadedVitrineVideoUrl || base.vitrineVideo,
      };
      const finalPhoto = updatedUser.photo;

      console.log('✅ Profil mis à jour - photo:', finalPhoto);

      // 4. Mettre à jour le parent (MonProfil)
      onUpdate(updatedUser);

      // 5. Mettre à jour la session globale (localStorage)
      try {
        const rawSession = localStorage.getItem("session_user");
        if (rawSession) {
          const parsed = JSON.parse(rawSession);
          if (parsed.userData) {
            parsed.userData = { ...parsed.userData, ...updatedUser };
          } else {
            Object.assign(parsed, updatedUser);
          }
          localStorage.setItem("session_user", JSON.stringify(parsed));
        }
      } catch {
        localStorage.setItem("session_user", JSON.stringify({ userData: updatedUser }));
      }

      // 6. Notifier les autres composants
      window.dispatchEvent(new Event("session-updated"));

      if (champsIgnores.length) {
        // Le reste est enregistré, mais on ne cache pas ce qui ne l'a pas été
        setAvertissement(trHors("Non enregistré pour l'instant : {a}.", { a: champsIgnores.map((x) => trHors(x)).join(", ") }));
      }
      terminer(Boolean(completedUser), numeroH);
    } catch (err) {
      const msg = (err as Error).message || "";
      if (completedUser) {
        // Le NuméroH et l'identité sont enregistrés : c'est une réussite.
        // Seul un détail (photo, vitrine…) a échoué : on le dit en orange.
        const profil: UserData = { ...completedUser, region: completedUser.regionOrigine ?? completedUser.region,
          telephone: completedUser.tel1 ?? completedUser.telephone };
        onUpdate(profil);
        window.dispatchEvent(new Event("session-updated"));
        setAvertissement(trHors("{a} Vous pourrez le refaire depuis votre profil.", { a: trHors(msg || "Un élément n'a pas pu être enregistré.") }));
        terminer(true, completedUser.numeroH || numeroH);
        return;
      }
      if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("Load failed")) {
        setError(tr("La connexion a été coupée pendant l'envoi. Vérifiez votre connexion internet puis réessayez."));
      } else {
        setError(trHors(msg || "Une erreur est survenue"));
      }
      modalRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setLoading(false);
    }
  };

  // Réussite : message vert, puis retour à l'accueil
  function terminer(nouveauNumeroH: boolean, numero?: string) {
    setError(null);
    setSuccess(nouveauNumeroH && numero
      ? trHors("Félicitations, votre profil est à jour ! Votre NuméroH : {a}", { a: numero })
      : trHors("Félicitations, votre profil est à jour !"));
    modalRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    // Après chaque enregistrement réussi : le message vert, puis on sort vers l'accueil
    setTimeout(() => {
      onClose();
      navigate("/compte");
    }, 2500);
  }

  if (!open || !formData) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100] p-4"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        className="bg-white rounded-xl shadow-xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-2xl font-bold">{tr("Mettre à jour mon profil")}</h3>
          <button
            className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-lg">
            {trHors(error)}
          </div>
        )}

        {success && (
          <div className="mb-4 p-3 bg-green-100 border border-green-400 text-green-700 rounded-lg font-medium text-center">
            ✅ {success}
          </div>
        )}

        {avertissement && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-300 text-amber-800 rounded-lg text-sm">
            {avertissement}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {provisoire && !success && (
            <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50">
              <p className="text-sm font-bold text-amber-900">{tr("Complétez votre profil pour recevoir votre NuméroH")}</p>
              <p className="text-xs text-amber-800 mt-1">
                {tr("Prénom, nom de famille, date de naissance, pays, région et ethnie (marqués *) créent votre NuméroH, votre identifiant dans l'arbre familial. Tout le reste peut être rempli maintenant ou plus tard.")}
              </p>
            </div>
          )}

          {/* Photo de profil */}
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              {photoPreview && !photoCassee ? (
                <img
                  src={photoPreview}
                  alt={tr("Photo de profil")}
                  onError={() => setPhotoCassee(true)}
                  className="w-32 h-32 rounded-full object-cover border-4 border-blue-500"
                />
              ) : (
                <div className="w-32 h-32 rounded-full bg-emerald-500 text-white flex items-center justify-center text-4xl font-bold border-4 border-blue-500">
                  {formData.prenom?.charAt(0) || "👤"}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                style={{ display: "none" }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
              >
                {tr("📷 Choisir une photo")}
              </button>
              {photoARecadrer && (
                <RecadrerPhoto
                  fichier={photoARecadrer}
                  onAnnuler={() => setPhotoARecadrer(null)}
                  onValider={(fichier, apercu) => {
                    setPhotoFile(fichier);
                    setPhotoPreview(apercu);
                    setPhotoCassee(false);
                    setPhotoARecadrer(null);
                  }}
                />
              )}
            </div>
            {photoCassee && !photoFile && (
              <p className="text-sm text-gray-600 text-center">{tr("Ajoutez votre photo de profil.")}</p>
            )}
          </div>

          {/* Vitrine du profil — ce que les autres voient de vous sur votre carte (badge 🪪) */}
          <div className="border border-emerald-200 rounded-xl p-4 bg-emerald-50">
            <h4 className="text-base font-semibold text-emerald-800 mb-1">{tr("🪪 Ma vitrine (badge de profil)")}</h4>
            <p className="text-xs text-emerald-700 mb-3">
              {tr("C'est ce que les autres verront de vous sur votre carte de profil : votre activité, 2 photos et une courte vidéo (5 secondes maximum). Une fois les 4 éléments remplis, un V s'affiche sur votre badge.")}
            </p>

            <div className="grid grid-cols-2 gap-3 mb-3">
              <div className="text-center">
                {vitrinePhoto1Preview ? (
                  <img src={vitrinePhoto1File ? apercuFichier(vitrinePhoto1Preview) : photoEnregistree(userData.vitrinePhoto1)} alt={tr("Photo vitrine 1")} className="w-full h-28 object-cover rounded-lg border border-emerald-200 mb-1" />
                ) : (
                  <div className="w-full h-28 rounded-lg border border-dashed border-emerald-300 bg-white flex items-center justify-center text-xs text-gray-400 mb-1">{tr("Photo 1")}</div>
                )}
                <input ref={vitrinePhoto1InputRef} type="file" accept="image/*" onChange={handleVitrinePhotoChange(1)} style={{ display: "none" }} />
                <button type="button" onClick={() => vitrinePhoto1InputRef.current?.click()} className="text-xs px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors">
                  📷 {formData.vitrinePhoto1 ? tr("Remplacer") : tr("Choisir")}
                </button>
              </div>
              <div className="text-center">
                {vitrinePhoto2Preview ? (
                  <img src={vitrinePhoto2File ? apercuFichier(vitrinePhoto2Preview) : photoEnregistree(userData.vitrinePhoto2)} alt={tr("Photo vitrine 2")} className="w-full h-28 object-cover rounded-lg border border-emerald-200 mb-1" />
                ) : (
                  <div className="w-full h-28 rounded-lg border border-dashed border-emerald-300 bg-white flex items-center justify-center text-xs text-gray-400 mb-1">{tr("Photo 2")}</div>
                )}
                <input ref={vitrinePhoto2InputRef} type="file" accept="image/*" onChange={handleVitrinePhotoChange(2)} style={{ display: "none" }} />
                <button type="button" onClick={() => vitrinePhoto2InputRef.current?.click()} className="text-xs px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors">
                  📷 {formData.vitrinePhoto2 ? tr("Remplacer") : tr("Choisir")}
                </button>
              </div>
            </div>

            {(vitrineVideoPreview || formData.vitrineVideo) && (
              <video
                src={vitrineVideoPreview || (formData.vitrineVideo as string)}
                controls
                className="w-full max-w-sm rounded-xl border border-emerald-200 shadow-sm mb-2"
                style={{ maxHeight: 200 }}
              />
            )}
            <div className="flex items-center gap-3 flex-wrap">
              <input ref={vitrineVideoInputRef} type="file" accept="video/*" onChange={handleVitrineVideoChange} style={{ display: "none" }} />
              <button type="button" onClick={() => vitrineVideoInputRef.current?.click()} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm transition-colors">
                {formData.vitrineVideo ? tr("🔄 Remplacer la vidéo (5s max)") : tr("🎥 Ajouter une vidéo (5s max)")}
              </button>
              {vitrineVideoFile && (
                <span className="text-sm text-green-700 font-medium">{tr("✓ Nouvelle vidéo prête")}</span>
              )}
            </div>
            {vitrineVideoError && (
              <p className="text-sm text-red-600 mt-2">{vitrineVideoError}</p>
            )}
          </div>

          {/* Informations personnelles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Prénom *")}
              </label>
              <input
                type="text"
                value={formData.prenom || ""}
                onChange={(e) => handleInputChange("prenom", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Nom de famille *")}
              </label>
              <input
                type="text"
                value={formData.nomFamille || ""}
                list={provisoire ? "famille-options" : undefined}
                onChange={(e) => handleInputChange("nomFamille", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("E-mail")}
              </label>
              <input
                type="email"
                value={formData.email || ""}
                onChange={(e) => handleInputChange("email", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {!formData.email && (
                <p className="text-xs text-amber-700 mt-1">
                  {tr("⚠️ Sans e-mail, votre compte ne pourra pas être récupéré si vous oubliez votre mot de passe.")}
                </p>
              )}
              {emailChange && (
                <div className="mt-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    {tr("Votre mot de passe (obligatoire pour changer d'e-mail)")}
                  </label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={motDePasseEmail}
                    onChange={(e) => setMotDePasseEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Téléphone")}
              </label>
              <input
                type="tel"
                value={formData.telephone || formData.tel1 || ""}
                onChange={(e) => {
                  handleInputChange("telephone", e.target.value);
                  handleInputChange("tel1", e.target.value);
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Personne en situation de handicap ?")}
                {formData.handicap && (
                  <span className="ml-2 text-xs text-amber-600 font-normal">{tr("🔒 Non modifiable après première saisie")}</span>
                )}
              </label>
              {formData.handicap ? (
                <input
                  type="text"
                  value={formData.handicap === "OUI" ? "Oui" : "Non"}
                  readOnly
                  className="w-full px-3 py-2 border border-gray-200 bg-gray-100 text-gray-700 rounded-lg cursor-not-allowed"
                />
              ) : (
                <select
                  value=""
                  onChange={(e) => handleInputChange("handicap", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">{tr("— Sélectionner —")}</option>
                  <option value="NON">{tr("Non")}</option>
                  <option value="OUI">{tr("Oui")}</option>
                </select>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Genre")}
              </label>
              <select
                value={formData.genre || ""}
                onChange={(e) => handleInputChange("genre", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">{tr("Sélectionner")}</option>
                <option value="HOMME">{tr("Homme")}</option>
                <option value="FEMME">{tr("Femme")}</option>
                <option value="AUTRE">{tr("Autre")}</option>
              </select>
            </div>
            <ChampIdentite label={provisoire ? "Date de naissance *" : "Date de naissance"} type="date" verrouille={Boolean(userData?.dateNaissance)}
              value={formData.dateNaissance || ""} onChange={(v) => handleInputChange("dateNaissance", v)} />
            {/* Génération : calculée depuis la date de naissance pour un compte provisoire */}
            {!provisoire && (
              <ChampIdentite label={tr("Génération")} type="text" verrouille={Boolean(userData?.generation)}
                value={formData.generation || ""} onChange={(v) => handleInputChange("generation", v)} />
            )}
            {choixPays ? (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{provisoire ? tr("Pays *") : tr("Pays")}</label>
                  <select
                    value={geo.paysCode ? `${geo.continentCode}_${geo.paysCode}` : ""}
                    onChange={(e) => {
                      const [continentCode, paysCode] = e.target.value ? e.target.value.split("_") : ["", ""];
                      const pays = countries.find((c) => c.code === paysCode && c.continentCode === continentCode);
                      setGeo({ paysCode, continentCode, regionCode: pays?.children?.[0]?.code || "" });
                      setFormData((prev) => prev && ({ ...prev, pays: pays?.name || "", region: "" }));
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">{tr("— Choisir un pays —")}</option>
                    {countries.map((c) => (
                      <option key={`${c.continentCode}_${c.code}`} value={`${c.continentCode}_${c.code}`}>{tr(c.name)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{provisoire ? tr("Région *") : tr("Région")}</label>
                  <input
                    type="text"
                    list="region-options"
                    value={formData.region || ""}
                    disabled={!geo.paysCode}
                    onChange={(e) => {
                      const v = e.target.value;
                      const r = regions.find((x) => x.name.toLowerCase() === v.trim().toLowerCase());
                      if (r) setGeo((g) => ({ ...g, regionCode: r.code }));
                      handleInputChange("region", v);
                    }}
                    placeholder={geo.paysCode ? tr("Choisissez ou tapez votre région") : tr("Choisissez d'abord le pays")}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
                  />
                  <datalist id="region-options">
                    {regions.map((x) => <option key={x.code} value={x.name} />)}
                  </datalist>
                </div>
              </>
            ) : (
              <>
                <ChampIdentite label={tr("Pays")} type="text" verrouille={Boolean(userData?.pays)}
                  value={formData.pays || ""} onChange={(v) => handleInputChange("pays", v)} />
                <ChampIdentite label={tr("Région")} type="text" verrouille={Boolean(userData?.region)}
                  value={formData.region || ""} onChange={(v) => handleInputChange("region", v)} />
              </>
            )}
            <ChampIdentite label={provisoire ? "Ethnie *" : "Ethnie"} type="text" verrouille={Boolean(userData?.ethnie)} list="ethnie-options"
              value={formData.ethnie || ""} onChange={(v) => handleInputChange("ethnie", v)} />
            <datalist id="ethnie-options">{ETHNIES.map((x) => <option key={x} value={x} />)}</datalist>
            <datalist id="famille-options">{FAMILLES.map((x) => <option key={x} value={x} />)}</datalist>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Nationalité")}
              </label>
              <input
                type="text"
                value={formData.nationalite || ""}
                onChange={(e) => handleInputChange("nationalite", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("Religion")}
              </label>
              <input
                type="text"
                value={formData.religion || ""}
                onChange={(e) => handleInputChange("religion", e.target.value)}
                placeholder={tr("Ex: Islam, Christianisme...")}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tr("🌐 Langues parlées")}
              </label>
              <input
                type="text"
                value={formData.languesAutre || ""}
                onChange={(e) => handleInputChange("languesAutre", e.target.value)}
                placeholder={tr("Ex: Français ; Pulaar ; Soussou ; Malinké ; Anglais")}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-xs text-gray-400 mt-1">{tr("Séparez chaque langue par un point-virgule ( ; )")}</p>
            </div>
          </div>

          {/* Compléter votre profil : jusqu'à 3 activités et 3 quartiers */}
          <div className="border-t pt-4">
            <h4 className="text-lg font-semibold mb-2">{tr("Compléter votre profil à 100%")}</h4>
            <p className="text-sm text-gray-500 mb-4">
              {tr("Ajoutez jusqu'à 3 activités professionnelles et jusqu'à 3 quartiers ou lieux de résidence.")}
            </p>
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Activité principale")}</label>
                <ActiviteChoix
                  value={formData.activite1 || ""}
                  onChange={(v) => handleInputChange("activite1", v)}
                  placeholder={tr("Sélectionner une activité")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {/* Spécialité — apparaît dès qu'une activité est choisie */}
                {formData.activite1 && (
                  <div className="mt-2">
                    <label className="block text-xs font-semibold text-emerald-700 mb-1">
                      {tr("🎯 Spécialité dans «")}{" "}{formData.activite1} »
                      <span className="text-gray-400 font-normal ml-1">{tr("(optionnel)")}</span>
                    </label>
                    <input
                      type="text"
                      value={formData.specialite || ""}
                      onChange={(e) => handleInputChange("specialite", e.target.value)}
                      placeholder={tr("Ex : Cardiologie, Maraîchage, Développement web…")}
                      className="w-full px-3 py-2 border-2 border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400 bg-emerald-50/30 text-sm"
                    />
                    {/* Preuve d'activité */}
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <label className="block text-xs font-semibold text-gray-600 mb-2">
                        {tr("📎 Preuve d'activité")}
                        <span className="text-gray-400 font-normal ml-1">{tr("(diplôme, attestation, carte pro…)")}</span>
                      </label>
                      <input
                        type="file"
                        accept="image/*,.pdf,.doc,.docx"
                        ref={preuveInputRef}
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null
                          setPreuveFile(file)
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => preuveInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-3 py-2 border border-dashed border-gray-400 rounded-lg text-sm text-gray-600 bg-gray-50 hover:bg-gray-100 transition-colors"
                      >
                        📎 {preuveFile ? preuveFile.name : (formData.preuve ? tr("Changer la preuve") : tr("Joindre un document"))}
                      </button>
                      {preuveFile && (
                        <button
                          type="button"
                          onClick={() => { setPreuveFile(null); if (preuveInputRef.current) preuveInputRef.current.value = '' }}
                          className="ml-2 text-xs text-red-500 hover:underline"
                        >
                          {tr("Supprimer")}
                        </button>
                      )}
                      {formData.preuve && !preuveFile && (
                        <p className="text-xs text-green-600 mt-1">{tr("✓ Preuve déjà enregistrée")}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {/* Statut matrimonial */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {tr("💍 Statut matrimonial")}
                  <span className="text-gray-400 font-normal ml-1">{tr("(vous pouvez le mettre à jour à tout moment)")}</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { val: 'Célibataire',   icon: '🔵' },
                    { val: 'Marié(e)',       icon: '💍' },
                    { val: 'Veuf/Veuve',    icon: '🕊️' },
                    { val: 'Divorcé(e)',    icon: '📝' },
                    { val: 'Séparé(e)',     icon: '↔️' },
                  ].map(({ val, icon }) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => handleInputChange("statutMatrimonial", formData.statutMatrimonial === val ? '' : val)}
                      className={`py-2 px-3 rounded-full border-2 text-sm font-medium transition-all ${
                        formData.statutMatrimonial === val
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-gray-400'
                      }`}
                    >
                      {icon} {val}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Activité 2 (optionnel)")}</label>
                <ActiviteChoix
                  value={formData.activite2 || ""}
                  onChange={(v) => handleInputChange("activite2", v)}
                  placeholder={tr("Ajouter une 2e activité...")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Activité 3 (optionnel)")}</label>
                <ActiviteChoix
                  value={formData.activite3 || ""}
                  onChange={(v) => handleInputChange("activite3", v)}
                  placeholder={tr("Ajouter une 3e activité...")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Quartier / lieu de résidence 1")}</label>
                <input
                  type="text"
                  list="lieu1-options"
                  value={formData.lieu1 || ""}
                  onChange={(e) => handleInputChange("lieu1", e.target.value)}
                  placeholder={tr("Choisissez dans la liste ou tapez le nom de votre quartier")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="lieu1-options">
                  {allQuartiers.map((loc) => (
                    <option key={loc.code} value={loc.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Quartier / lieu 2 (optionnel)")}</label>
                <input
                  type="text"
                  list="lieu2-options"
                  value={formData.lieu2 || ""}
                  onChange={(e) => handleInputChange("lieu2", e.target.value)}
                  placeholder={tr("Choisissez dans la liste ou tapez le nom du lieu")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="lieu2-options">
                  {allQuartiers.map((loc) => (
                    <option key={loc.code} value={loc.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Quartier / lieu 3 (optionnel)")}</label>
                <input
                  type="text"
                  list="lieu3-options"
                  value={formData.lieu3 || ""}
                  onChange={(e) => handleInputChange("lieu3", e.target.value)}
                  placeholder={tr("Choisissez dans la liste ou tapez le nom du lieu")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="lieu3-options">
                  {allQuartiers.map((loc) => (
                    <option key={loc.code} value={loc.name} />
                  ))}
                </datalist>
              </div>
              {/* Préfecture : sa salle dans Terre ADAM (comme à l'inscription) */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Préfecture")}</label>
                <input
                  type="text"
                  list="prefecture-options"
                  value={formData.prefecture || ""}
                  onChange={(e) => handleInputChange("prefecture", e.target.value)}
                  placeholder={tr("Choisissez dans la liste ou tapez le nom de la préfecture")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="prefecture-options">
                  {allPrefectures.map((loc) => (
                    <option key={loc.code} value={loc.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Sous-préfecture")}</label>
                <input
                  type="text"
                  list="sous-prefecture-options"
                  value={formData.sousPrefecture || ""}
                  onChange={(e) => handleInputChange("sousPrefecture", e.target.value)}
                  placeholder={tr("Choisissez dans la liste ou tapez le nom de la sous-préfecture")}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="sous-prefecture-options">
                  {allSousPrefectures.map((loc) => (
                    <option key={loc.code} value={loc.name} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          {/* Informations familiales */}
          <div className="border-t pt-4">
            <h4 className="text-lg font-semibold mb-4">{tr("Informations familiales")}</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("NuméroH / NumeroHD du père")}
                </label>
                <input
                  type="text"
                  value={formData.numeroHPere || ""}
                  onChange={(e) => handleInputChange("numeroHPere", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {tr("NuméroH / NumeroHD de la mère")}
                </label>
                <input
                  type="text"
                  value={formData.numeroHMere || ""}
                  onChange={(e) => handleInputChange("numeroHMere", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-3 pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-gray-300 hover:bg-gray-400 text-gray-700 rounded-lg transition-colors"
            >
              {tr("Annuler")}
            </button>
            <button
              type="submit"
              disabled={loading || Boolean(success)}
              className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? tr("Enregistrement...") : provisoire ? tr("✅ Enregistrer et recevoir mon NuméroH") : tr("Enregistrer")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

