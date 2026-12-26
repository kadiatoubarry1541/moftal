import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { AdCarousel } from "../components/AdCarousel";

// L'arbre de la famille, ouvert dès l'accueil (chargé à part : il est lourd)
const ArbreFamille = lazy(() => import("./famille/Arbre"));
const FloatingGuideIA = lazy(() => import("../components/FloatingGuideIA").then(m => ({ default: m.FloatingGuideIA })));

interface UserData {
  numeroH: string;
  prenom: string;
  nomFamille: string;
  generation: string;
  ethnie: string;
  region: string;
  photo?: string;
  manPhoto?: string;
  familyPhoto?: string;
  photoPreview?: string;
  logo?: string;
  role?: string;
  isAdmin?: boolean;
  email?: string;
  pays?: string;
  nationalite?: string;
  prenomPere?: string;
  prenomMere?: string;
  numeroHPere?: string;
  numeroHMere?: string;
  genre?: string;
  dateNaissance?: string;
  age?: number;
  telephone?: string;
  tel1?: string;
  [key: string]: string | number | boolean | undefined;
}

export function UserDashboard() {
  const [userData, setUserData] = useState<UserData | null>(null);
  const navigate = useNavigate();

  // Fonction pour charger les données utilisateur depuis localStorage
  const loadUserData = () => {
    const sessionData = JSON.parse(
      localStorage.getItem("session_user") || "{}",
    );
    const user = sessionData.userData || sessionData;
    if (!user.numeroH) {
      navigate("/login");
      return;
    }
    setUserData(user as UserData);
  };

  useEffect(() => {
    loadUserData();

    // Écouter les mises à jour de session (ex: après modification de profil/photo)
    const handleSessionUpdate = () => loadUserData();
    window.addEventListener("session-updated", handleSessionUpdate);
    return () => window.removeEventListener("session-updated", handleSessionUpdate);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  // Le bouton message (qui monte et descend sur le bord droit) s'arrête toujours
  // au-dessus du Guide IA : les deux ne se touchent jamais.
  const guideRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = guideRef.current;
    if (!el) return;
    const racine = document.documentElement;
    const placer = () => {
      const guide = el.getBoundingClientRect();
      const haut = guide.top;
      // Le bouton message est à gauche du Guide IA, sans bouger : au-dessus, il cachait
      // la case « VOUS » de l'arbre. Téléphone couché (la page défile) : place habituelle.
      const aCote = window.innerHeight > 500 && guide.height > 0;
      racine.classList.toggle("messagerie-a-cote", aCote);
      if (aCote) {
        racine.style.setProperty("--bas-messagerie", `${Math.round(window.innerHeight - guide.bottom)}px`);
        racine.style.setProperty("--droite-messagerie", `${Math.round(racine.clientWidth - guide.left + 8)}px`);
        return;
      }
      racine.style.removeProperty("--droite-messagerie");
      racine.style.setProperty("--bas-messagerie", `${Math.max(112, Math.round(window.innerHeight - haut + 12))}px`);
    };
    placer();
    // L'annonce arrive après coup : on suit sa taille pour replacer le bouton message
    const ro = new ResizeObserver(placer);
    ro.observe(document.body);
    if (el.parentElement) ro.observe(el.parentElement);
    // L'arbre grandit (formulaire ouvert, nouveau membre) : l'annonce descend avec les boutons
    const arbre = document.querySelector(".arbre-accueil");
    if (arbre) ro.observe(arbre);
    ro.observe(el); // le Guide IA se charge à part : sa hauteur arrive après
    window.addEventListener("resize", placer);
    return () => { ro.disconnect(); window.removeEventListener("resize", placer); racine.style.removeProperty("--bas-messagerie"); racine.style.removeProperty("--droite-messagerie"); racine.classList.remove("messagerie-a-cote"); };
  }, [userData]);

  if (!userData) {
    return (
      <div className="user-dashboard bg-gray-50 dark:bg-gray-900 min-h-screen p-4 sm:p-6 lg:p-8">
        <div className="max-w-7xl mx-auto">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 sm:p-6">
            <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded w-1/3 mb-4 animate-pulse"></div>
            <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-2/3 animate-pulse"></div>
          </div>
        </div>
      </div>
    );
  }

  // L'accueil : la carte de l'arbre et l'arbre de la famille — c'est lui qui défile
  // s'il est grand —, puis le Guide IA et l'annonce, juste au-dessus de la barre
  // des 6 boutons (tout en bas).
  return (
    <div className="user-dashboard bg-white dark:bg-gray-900 flex-1 min-h-0 flex flex-col">
      <div className="arbre-accueil flex-1 min-h-0 overflow-y-auto px-[10px]">
        <Suspense fallback={<div className="h-24 m-2 rounded-xl bg-gray-100 animate-pulse" />}>
          <ArbreFamille accueil />
        </Suspense>
      </div>
      {/* L'annonce est au milieu de la place libre : même distance avec l'arbre et avec
          les 6 boutons. Le Guide IA et le bouton message la suivent. */}
      <div className="zone-annonce shrink-0 flex flex-col">
      <div className="flex flex-col relative">
        {/* Guide IA : juste au-dessus de l'annonce, à droite, sans la cacher */}
        <div ref={guideRef} className="absolute right-3 bottom-full z-10 mb-1">
          <Suspense fallback={null}>
            <FloatingGuideIA />
          </Suspense>
        </div>
        <AdCarousel fill />
      </div>
      </div>
    </div>
  );
}

export default UserDashboard;
