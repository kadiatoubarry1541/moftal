import { createContext, useContext } from 'react';

/**
 * Vrai quand une sous-page (Santé, Éducation, Commerce…) est affichée à
 * l'intérieur de la page Services : l'en-tête de Services sert alors de retour,
 * la sous-page cache son propre bouton « Retour », et ses listes d'établissements
 * utilisent la recherche du haut de Services. Le reste de son contenu ne change pas.
 */
export const ServicesIntegreContext = createContext(false);

export const useServicesIntegre = () => useContext(ServicesIntegreContext);
