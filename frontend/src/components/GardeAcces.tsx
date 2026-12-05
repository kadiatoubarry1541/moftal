import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { getSessionUser, isAdmin, isMasterAdmin } from "../utils/auth";

// Pages personnelles : sans connexion, on envoie vers la page de connexion
// (puis on revient ici), au lieu d'afficher une page vide qui ne peut rien enregistrer.
export function Connecte({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!localStorage.getItem("token")) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

// Pages de l'administration : réservées aux admins (le serveur refuse aussi les données).
export function AdminSeulement({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!localStorage.getItem("token")) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  const user = getSessionUser();
  if (!user || (!isAdmin(user) && !isMasterAdmin(user))) return <Navigate to="/compte" replace />;
  return <>{children}</>;
}
