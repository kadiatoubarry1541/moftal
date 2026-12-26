// Un lien qui ouvre une discussion dans une autre messagerie n'est jamais proposé :
// on se parle dans la messagerie Moftal. Les autres liens (site d'un professionnel…)
// restent. Mêmes adresses que backend/src/utils/filtreContacts.js.
const MESSAGERIE = /(^|[^a-z0-9-])((wa\.me|m\.me|t\.me|line\.me|signal\.(me|group)|imo\.im|ig\.me|discord\.gg|msng\.link|whatsapp\.com|messenger\.com|telegram\.(me|org|dog)|viber\.(com|me)|wechat\.com|facebook\.com\/messages|instagram\.com\/direct)(?![a-z0-9.-]*[a-z0-9])|(whatsapp|fb-messenger|tg|viber|sgnl):\/\/)/i;
export const estLienMessagerie = (lien: string | null | undefined) => MESSAGERIE.test(String(lien || ""));
