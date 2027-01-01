import { trHors, localeDate } from "../i18n/traduction";
import { useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import { useNavigate } from "react-router-dom";
import { ReçuTransaction } from "../components/ReçuTransaction";
import type { CompteFamille } from '../types/compteFamille';
import type { DonneesReçu } from '../components/ReçuTransaction';
import LogoArbreFamille from "../components/LogoArbreFamille";

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  [key: string]: unknown;
}

export default function Probleme() {
  const { tr } = useTraduction()
  const [userData, setUserData] = useState<UserData | null>(null);
  const navigate = useNavigate();
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [familyMedia, setFamilyMedia] = useState<Array<{
    id: string;
    authorName: string;
    mediaType: 'image' | 'video';
    description?: string | null;
    mediaUrl: string;
    created_at: string;
  }>>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  // Toutes les explications détaillées sont regroupées dans une seule fenêtre
  const [showAide, setShowAide] = useState(false);

  // Moftal Pay — paiement santé depuis problème familial
  const API = import.meta.env.VITE_API_URL || 'http://localhost:5002';
  const [fundCompte, setFundCompte] = useState<CompteFamille | null>(null);
  const [showMoftalPay, setShowMoftalPay] = useState(false);
  const [moftalMontant, setMoftalMontant] = useState('');
  const [moftalBenef, setMoftalBenef] = useState('');
  const [moftalContact, setMoftalContact] = useState('');
  const [moftalRaison, setMoftalRaison] = useState('');
  const [moftalLoading, setMoftalLoading] = useState(false);
  const [moftalReçu, setMoftalReçu] = useState<DonneesReçu | null>(null);
  // Numéro de sang de la famille = code de l'arbre (F<famille>S<sang>, ex. F2S1).
  // Jamais le NuméroH d'une personne.
  const [arbreCode, setArbreCode] = useState<{ familyCode: string | null; activationRequise: boolean; nbMembres: number } | null>(null);

  useEffect(() => {
    const session = localStorage.getItem("session_user");
    if (!session) {
      navigate("/login");
      return;
    }

    try {
      const parsed = JSON.parse(session);
      const user = parsed.userData || parsed;
      if (!user || !user.numeroH) {
        navigate("/login");
        return;
      }
      setUserData(user);
    } catch {
      navigate("/login");
    }
  }, [navigate]);

  // Charger le compte famille Moftal Pay pour paiement santé
  useEffect(() => {
    const loadFund = async () => {
      if (!userData) return;
      const token = localStorage.getItem("token");
      try {
        const res = await fetch(`${API}/api/family-fund/mon-compte`, {
          headers: { Authorization: token ? `Bearer ${token}` : "" },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.existe) setFundCompte(data.compte);
        }
      } catch { /* ignore */ }
    };
    loadFund();
  }, [userData, API]);

  // Charger le numéro de sang de la famille depuis l'arbre (base de données)
  useEffect(() => {
    if (!userData) return;
    const token = localStorage.getItem("token");
    fetch(`${API}/api/family-tree/tree`, { headers: { Authorization: token ? `Bearer ${token}` : "" } })
      .then(r => r.json())
      .then(d => {
        if (d?.success && d.tree) {
          setArbreCode({
            familyCode: d.tree.familyCode || null,
            activationRequise: !!d.tree.codePaiementRequis,
            nbMembres: d.tree.memberCount || 0,
          });
        } else {
          setArbreCode({ familyCode: null, activationRequise: false, nbMembres: 0 });
        }
      })
      .catch(() => setArbreCode({ familyCode: null, activationRequise: false, nbMembres: 0 }));
  }, [userData, API]);

  const payerSante = async () => {
    const montant = parseInt(moftalMontant);
    if (!montant || montant < 100) return alert(tr("Montant invalide"));
    if (!moftalBenef) return alert(tr("Indiquez le bénéficiaire (clinique ou médecin)"));
    if (!fundCompte?.estAdmin) return alert(tr("Seuls les administrateurs du compte peuvent effectuer des paiements."));
    setMoftalLoading(true);
    try {
      const token = localStorage.getItem("token");
      const r = await fetch(`${API}/api/family-fund/payer`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "paiement_sante",
          montant,
          beneficiaireNom: moftalBenef,
          beneficiaireContact: moftalContact,
          description: moftalRaison || "Problème de santé familial",
        }),
      });
      const d = await r.json();
      if (d.success) {
        setMoftalReçu({
          id: Date.now().toString(),
          type: "paiement_sante",
          montant,
          date: new Date().toISOString(),
          acteurNom: `${userData?.prenom || ""} ${userData?.nomFamille || ""}`.trim(),
          beneficiaireNom: moftalBenef,
          beneficiaireContact: moftalContact,
          description: moftalRaison || "Problème de santé familial",
          nomFamille: fundCompte?.nomFamille,
        });
        setMoftalMontant(""); setMoftalBenef(""); setMoftalContact(""); setMoftalRaison("");
        setShowMoftalPay(false);
      } else {
        alert(trHors(d.message));
      }
    } finally {
      setMoftalLoading(false);
    }
  };

  useEffect(() => {
    const loadMedia = async () => {
      if (!userData) return;
      try {
        setLoadingMedia(true);
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/api/family/problems/media`, {
          headers: {
            Authorization: token ? `Bearer ${token}` : "",
          },
        });
        if (!res.ok) return;
        const data = await res.json();
        setFamilyMedia(data.items || []);
      } catch {
        // on garde la page même si la liste échoue
      } finally {
        setLoadingMedia(false);
      }
    };
    loadMedia();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [userData]);

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    try {
      setUploading(true);
      setUploadError(null);
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("media", file);
      formData.append("description", description);
      const res = await fetch(`${API}/api/family/problems/media`, {
        method: "POST",
        headers: {
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setUploadError(trHors(data.message || "Impossible d'enregistrer la vidéo."));
        return;
      }
      setDescription("");
      setFamilyMedia((prev) => [data.item, ...prev]);
    } catch {
      setUploadError(trHors("Erreur réseau. Réessayez plus tard."));
    } finally {
      setUploading(false);
    }
  };

  if (!userData) {
    return (
      <div className="relative min-h-screen bg-gray-50 flex items-center justify-center">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="text-center">
          <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-red-600 mx-auto" />
          <p className="mt-4 text-gray-600">
            {tr("Chargement de la caisse familiale...")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header : titre, une phrase, et l'accès aux explications */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between items-start gap-3 py-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{tr("💰 Caisse")}</h1>
              <p className="mt-1 text-sm text-gray-600">{tr("Aider ensemble un membre de la famille malade.")}</p>
            </div>
            <button
              onClick={() => navigate("/famille/moi/arbre")}
              className="shrink-0 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm px-3 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {tr("← Mon arbre")}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAide(true)}
            className="mb-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold hover:bg-emerald-100"
          >
            {tr("❓ Comment ça marche ?")}
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* ─── Moftal Pay Famille : en premier, c'est le but de cette page ─── */}
        <div className="rounded-xl shadow-sm p-4 sm:p-5 border border-emerald-200" style={{ background: 'linear-gradient(135deg,#f0fdf0,#dcfcdc)' }}>
          <div className="flex items-center gap-3 mb-3">
            <span className="text-3xl">💰</span>
            <div>
              <h2 className="text-lg font-bold text-emerald-900">{tr("Moftal Pay Famille")}</h2>
              <p className="text-sm text-emerald-700">
                {fundCompte
                  ? <>{tr("Solde santé disponible :")}{" "}<strong>{(fundCompte.soldes?.sante || 0).toLocaleString()} GNF</strong></>
                  : tr("L'argent de la famille : soins, urgences et autres besoins.")}
              </p>
            </div>
          </div>

          {/* Accès rapide à Moftal Pay (toujours visible) */}
          <button
            onClick={() => navigate('/compte-famille')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-bold text-sm mb-3"
            style={{ background: 'linear-gradient(135deg,#1a8f1a,#0891b2)' }}
          >
            {tr("💰 Compte Famille Moftal Pay")}
          </button>

          {fundCompte ? (
            <>
              {!fundCompte.estAdmin && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
                  {tr("⚠️ Seuls les responsables du compte peuvent payer.")}
                </p>
              )}

              {fundCompte.estAdmin && (
                <>
                  <button
                    onClick={() => setShowMoftalPay(v => !v)}
                    className="w-full py-2.5 rounded-xl text-white font-bold text-sm mb-3"
                    style={{ background: 'linear-gradient(135deg,#1a8f1a,#156315)' }}
                  >
                    {showMoftalPay ? tr("✕ Annuler") : tr("🏥 Payer une clinique ou médecin")}
                  </button>

                  {showMoftalPay && (
                    <div className="space-y-3 bg-white rounded-xl p-4 border border-emerald-100">
                      <p className="text-xs text-emerald-700 font-semibold">{tr("Paiement depuis la caisse santé de la famille")}</p>
                      <input type="number" value={moftalMontant} onChange={e => setMoftalMontant(e.target.value)}
                        placeholder={tr("Montant en GNF")} min="100"
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none" />
                      <input type="text" value={moftalBenef} onChange={e => setMoftalBenef(e.target.value)}
                        placeholder={tr("Clinique / médecin (bénéficiaire)")}
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none" />
                      <input type="text" value={moftalContact} onChange={e => setMoftalContact(e.target.value)}
                        placeholder={tr("Numéro Orange Money ou MTN MoMo du bénéficiaire")}
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none" />
                      <textarea value={moftalRaison} onChange={e => setMoftalRaison(e.target.value)}
                        placeholder={tr("Raison (ex: hospitalisation de Mamadou, 3 jours en clinique...)")}
                        rows={2}
                        className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none resize-none" />
                      <button onClick={payerSante} disabled={moftalLoading}
                        className="w-full py-3 rounded-xl text-white font-bold text-sm disabled:opacity-50"
                        style={{ background: 'linear-gradient(135deg,#1a8f1a,#156315)' }}>
                        {moftalLoading ? tr("Traitement...") : tr("✅ Confirmer le paiement santé")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {tr("Pas encore de Compte Famille : touchez le bouton ci-dessus.")}
            </p>
          )}
        </div>

        {/* Numéro de sang de la famille : code de l'arbre (F…S…), jamais un NuméroH */}
        <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-4 sm:p-5">
          <h2 className="text-lg font-bold text-emerald-800">{tr("🩸 Numéro de sang de la famille")}</h2>
          {arbreCode === null ? (
            <p className="text-sm text-emerald-900">{tr("Chargement…")}</p>
          ) : arbreCode.familyCode ? (
            <>
              <p className="text-sm text-emerald-900 mb-3">{tr("Partagez-le pour que chacun sache où envoyer l'aide.")}</p>
              <div className="inline-flex items-center px-4 py-2 rounded-lg bg-white border border-emerald-300 shadow-sm">
                <span className="font-mono font-bold text-base sm:text-lg tracking-widest text-emerald-900">{arbreCode.familyCode}</span>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-emerald-900 mb-3">
                {arbreCode.activationRequise
                  ? tr("Votre famille n'a pas encore son numéro : activez votre arbre pour l'obtenir.")
                  : tr("Votre famille recevra son numéro quand l'arbre aura au moins 3 membres confirmés (actuellement {n}).", { n: arbreCode.nbMembres })}
              </p>
              <button
                type="button"
                onClick={() => navigate("/famille/moi/arbre")}
                className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                <span className="mr-2 inline-flex rounded-md bg-white p-0.5"><LogoArbreFamille size={20} /></span>
                {arbreCode.activationRequise ? tr("Activer mon arbre") : tr("Compléter mon arbre")}
              </button>
            </>
          )}
        </div>

        {/* Zone de partage des vidéos / preuves pour les problèmes de santé familiaux */}
        <div className="bg-white rounded-xl shadow-sm p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{tr("🏥 Santé de la famille")}</h2>
            <p className="text-sm text-gray-600">{tr("Montrez à la famille quand un membre est malade.")}</p>
          </div>

          <div className="flex flex-col md:flex-row gap-3 items-start md:items-center">
            <div className="flex-1 w-full">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                placeholder={tr("Décrivez brièvement le problème de santé (facultatif)...")}
                rows={2}
              />
            </div>
            <div>
              <label className="inline-flex items-center px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg cursor-pointer">
                <span>{uploading ? tr("Envoi...") : tr("📤 Publier une vidéo")}</span>
                <input
                  type="file"
                  accept="video/*,image/*"
                  data-duree-max-video="10"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    // Vidéo : 10 secondes au maximum (vérifié par data-duree-max-video)
                    handleUpload(file);
                  }}
                />
              </label>
            </div>
          </div>
          {uploadError && (
            <p className="text-sm text-red-600">{uploadError}</p>
          )}

          <div className="mt-4 space-y-3">
            {loadingMedia ? (
              <p className="text-sm text-gray-500">{tr("Chargement des vidéos de la famille...")}</p>
            ) : familyMedia.length === 0 ? (
              <p className="text-sm text-gray-500">
                {tr("Aucune vidéo pour le moment.")}
              </p>
            ) : (
              familyMedia.map((m) => (
                <div
                  key={m.id}
                  className="border border-gray-200 rounded-lg p-3 flex flex-col sm:flex-row gap-3 items-start"
                >
                  <div className="w-full sm:w-64">
                    {m.mediaType === "video" ? (
                      <video src={m.mediaUrl} controls className="w-full h-40 bg-black rounded-lg" />
                    ) : (
                      <img src={m.mediaUrl} alt="" className="w-full h-40 object-cover rounded-lg" />
                    )}
                  </div>
                  <div className="flex-1 text-sm text-gray-700">
                    <p className="font-semibold text-gray-900 mb-1">{m.authorName}</p>
                    {m.description && <p className="mb-1">{m.description}</p>}
                    <p className="text-xs text-gray-500">
                      {tr("Partagé le")}{" "}{new Date(m.created_at).toLocaleString(localeDate())}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Fenêtre « Comment ça marche ? » : toutes les explications détaillées */}
        {showAide && (
          <div
            className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
            onClick={() => setShowAide(false)}
          >
            <div
              className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 text-sm text-gray-700"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-gray-900">{tr("❓ Comment ça marche ?")}</h2>
                <button
                  type="button"
                  onClick={() => setShowAide(false)}
                  aria-label={tr("Fermer")}
                  className="w-8 h-8 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
                >✕</button>
              </div>

              <section>
                <h3 className="font-bold text-gray-900">{tr("💰 À quoi sert cette page ?")}</h3>
                <p>
                  {tr("C'est la page d'entraide de la famille : assistance santé et soutien aux membres dans le besoin (maladie, situations difficiles). Quand quelqu'un est malade, c'est ici que l'information et les preuves (vidéos, photos) sont réunies.")}
                </p>
              </section>

              <section>
                <h3 className="font-bold text-gray-900">{tr("🩸 Numéro de sang de la famille")}</h3>
                <p>
                  {tr("C'est le")}{" "}<strong>{tr("code unique de votre lignée")}</strong>{" "}{tr("(par exemple")}{" "}<strong>F2S1</strong>{tr(") : F est le numéro du nom de famille, S le numéro de sang de votre arbre. Il n'est jamais répété et ce n'est pas le NuméroH d'une personne.")}
                </p>
                <p className="mt-1">
                  {tr("Il est attribué quand l'arbre compte au moins 3 membres confirmés et qu'il est activé. Partagez-le dans la famille pour que tout le monde sache où envoyer l'aide.")}
                </p>
              </section>

              <section>
                <h3 className="font-bold text-gray-900">{tr("🏥 Santé de la famille")}</h3>
                <p>
                  {tr("Quand un membre de la famille est malade, publiez une")}{" "}<strong>{tr("vidéo")}</strong>{" "}{tr("(ou une photo) pour expliquer la situation, avec une courte description si vous voulez.")}
                </p>
                <p className="mt-1">{tr("Seuls les membres qui ont le même nom de famille peuvent voir ces vidéos et photos.")}</p>
              </section>

              <section>
                <h3 className="font-bold text-gray-900">{tr("💰 Moftal Pay Famille")}</h3>
                <p>
                  Le <strong>{tr("Compte Famille")}</strong>{" "}{tr("réunit l'argent déposé par les membres. Sa partie « santé » sert à payer directement une clinique ou un médecin.")}
                </p>
                <p className="mt-1">
                  {tr("Seuls les responsables (administrateurs) du Compte Famille peuvent faire un paiement. Chaque paiement donne un reçu.")}
                </p>
                <p className="mt-1">
                  {tr("Si la famille n'a pas encore de Compte Famille, le bouton « Compte Famille Moftal Pay » permet d'en créer un et de commencer à gérer le budget familial.")}
                </p>
              </section>
            </div>
          </div>
        )}

        {/* Reçu Moftal Pay */}
        {moftalReçu && (
          <ReçuTransaction
            id={moftalReçu.id}
            type={moftalReçu.type}
            montant={moftalReçu.montant}
            date={moftalReçu.date}
            acteurNom={moftalReçu.acteurNom}
            beneficiaireNom={moftalReçu.beneficiaireNom}
            beneficiaireContact={moftalReçu.beneficiaireContact}
            description={moftalReçu.description}
            nomFamille={moftalReçu.nomFamille}
            onClose={() => setMoftalReçu(null)}
          />
        )}
      </div>
    </div>
  );
}

