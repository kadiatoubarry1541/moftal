import { useI18n } from "../i18n/useI18n";
const mediaSrc = (u: string) => (/^(https?:|data:)/i.test(u) ? u : `${(import.meta.env.VITE_API_URL || "http://localhost:5002").replace(/\/api\/?$/, "")}${u}`);

// Contenu d'un cours tel que le serveur l'enregistre (fichier et / ou texte) ;
// les anciens cours ont parfois juste l'adresse du fichier ou le texte.
export type ContenuCours = string | { mediaUrl?: string; mediaType?: string; text?: string } | null | undefined;
export interface CoursLisible { title: string; type?: string; description?: string; content?: ContenuCours }

export default function LectureCours({ cours, onClose }: { cours: CoursLisible; onClose: () => void }) {
  const { t } = useI18n();
  const c = cours.content;
  const estLien = typeof c === "string" && /^(https?:|\/|data:)/.test(c);
  const url = typeof c === "string" ? (estLien ? c : "") : c?.mediaUrl || "";
  const texte = typeof c === "string" ? (estLien ? "" : c) : c?.text || "";
  const genre = (typeof c === "object" && c?.mediaType) || `${cours.type || ""}/`;
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-start gap-3 mb-4">
          <h3 className="text-xl font-bold text-gray-900">{cours.title}</h3>
          <button onClick={onClose} aria-label={t("btn.close")} className="text-gray-500 hover:text-gray-700 text-2xl leading-none">✕</button>
        </div>
        {cours.description && <p className="text-gray-600 mb-4">{cours.description}</p>}
        {url && (genre.startsWith("audio/") ? <audio controls className="w-full mb-4" src={mediaSrc(url)} />
          : genre.startsWith("video/") ? <video controls playsInline className="w-full rounded-lg mb-4" src={mediaSrc(url)} />
          : genre.startsWith("image/") ? <img src={mediaSrc(url)} alt={cours.title} className="w-full rounded-lg mb-4" />
          : <a href={mediaSrc(url)} target="_blank" rel="noopener noreferrer" className="block text-center mb-4 bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg">📄 {t("education.consult_btn")}</a>)}
        {texte && <div className="whitespace-pre-wrap text-gray-700 leading-relaxed mb-4">{texte}</div>}
        {!url && !texte && <p className="text-center text-gray-500 py-8">{t("education.content_not_available")}</p>}
        <button onClick={onClose} className="w-full bg-gray-600 hover:bg-gray-700 text-white py-2 rounded-lg transition-colors">{t("btn.close")}</button>
      </div>
    </div>
  );
}
