// Rappel par message (frais impayés, rendez-vous, loyer…) : il part dans la
// messagerie Moftal du client, jamais dans une autre application.
// Textes dans la langue choisie (trHors) ; chiffres latins même en arabe.
import { trHors, langueCourante } from "../i18n/traduction";
import { config } from "../config/api";

const locale = () => (langueCourante() === "ar" ? "ar-u-nu-latn" : "fr-FR");

/** Envoie le message au client dans la messagerie Moftal. Renvoie vrai s'il est parti. */
export async function envoyerRappel(tenantCode: string | undefined, telephone: string | null | undefined, message: string, demander = true): Promise<boolean> {
  const tel = String(telephone || "").trim();
  if (!tel) { alert(trHors("Aucun numéro de téléphone enregistré pour envoyer le rappel.")); return false; }
  if (demander && !confirm(`${trHors("Envoyer ce message dans Moftal ?")}\n\n${message}`)) return false;
  try {
    const r = await fetch(`${config.API_BASE_URL}/message-client/${encodeURIComponent(tenantCode || "")}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ telephone: tel, message }),
    });
    const d = await r.json().catch(() => ({}));
    alert(d.success ? trHors("✅ Message envoyé dans Moftal. La réponse arrivera dans votre bouton Message.")
      : trHors(d.message || "Le message n'a pas été envoyé. Réessayez."));
    return !!d.success;
  } catch {
    alert(trHors("Connexion coupée : le message n'a pas été envoyé. Réessayez."));
    return false;
  }
}

export const gnfTexte = (n: unknown) => `${(Number(n) || 0).toLocaleString(locale())} GNF`;
export const dateTexte = (d: unknown) => {
  const x = d ? new Date(d as string) : null;
  return x && !isNaN(x.getTime()) ? x.toLocaleDateString(locale(), { day: "numeric", month: "long" }) : "";
};
