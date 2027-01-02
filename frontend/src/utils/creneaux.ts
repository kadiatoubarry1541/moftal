import { localeDate } from "../i18n/traduction";

export const API_RDV = `${import.meta.env.VITE_API_URL || "http://localhost:5002"}/api/appointments`;
export interface JourLibre { jour: string; heures: string[] }

/** « 2027-01-04 » → « lundi 4 janvier », dans la langue choisie. */
export const nomDuJour = (jour: string, court = false) =>
  new Date(`${jour}T00:00:00Z`).toLocaleDateString(localeDate(), { weekday: court ? "short" : "long", day: "numeric", month: court ? "short" : "long", timeZone: "UTC" });
