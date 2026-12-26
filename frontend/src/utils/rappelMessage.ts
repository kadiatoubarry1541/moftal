// Rappel à un client (frais impayés, rendez-vous, loyer…) : envoyé dans la
// messagerie Moftal, où il peut répondre. Jamais par une autre application.
// Textes dans la langue choisie (trHors) ; chiffres latins même en arabe.
import { trHors, langueCourante } from "../i18n/traduction";
import { config } from "../config/api";

const locale = () => (langueCourante() === "ar" ? "ar-u-nu-latn" : "fr-FR");

export async function envoyerRappel(tenantCode: string | undefined, telephone: string | null | undefined, message: string) {
  if (!String(telephone || "").replace(/\D/g, "")) { alert(trHors("Aucun numéro de téléphone enregistré pour envoyer le rappel.")); return; }
  if (!window.confirm(`${trHors("Envoyer ce message dans la messagerie Moftal ?")}\n\n${message}`)) return;
  try {
    const r = await fetch(`${config.API_BASE_URL}/site-mgmt/${encodeURIComponent(tenantCode || "")}/message-client`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
      body: JSON.stringify({ telephone, message }),
    });
    const d = await r.json();
    alert(trHors(d.success ? "✅ Message envoyé dans la messagerie Moftal." : d.message || "Le message n'a pas été envoyé. Réessayez."));
  } catch {
    alert(trHors("Le message n'a pas été envoyé. Réessayez."));
  }
}

export const gnfTexte = (n: unknown) => `${(Number(n) || 0).toLocaleString(locale())} GNF`;
export const dateTexte = (d: unknown) => {
  const x = d ? new Date(d as string) : null;
  return x && !isNaN(x.getTime()) ? x.toLocaleDateString(locale(), { day: "numeric", month: "long" }) : "";
};
