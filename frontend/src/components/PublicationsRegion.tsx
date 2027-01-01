import { useEffect, useState } from "react";
import { useTraduction, localeDate } from "../i18n/traduction";
import ErreurChargement from "./ErreurChargement";

const API = (import.meta.env.VITE_API_URL || "http://localhost:5002").replace(/\/api\/?$/, "");
interface Publication {
  id: string | number;
  type: string;
  title: string;
  content?: string | null;
  date?: string | null;
  details?: { time?: string; location?: string; maxParticipants?: number; priority?: string } | null;
  auteur_nom?: string | null;
  created_at: string;
}

/** Événements et annonces publiés par les membres dans une région. */
export default function PublicationsRegion({ region, version }: { region: string; version: number }) {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<Publication[]>([]);
  const [erreur, setErreur] = useState(false);
  const [essai, setEssai] = useState(0);

  useEffect(() => {
    let actif = true;
    const lire = async (genre: string) => {
      const r = await fetch(`${API}/api/regions/${region}/${genre}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
      if (!r.ok) throw new Error();
      return ((await r.json()).items || []) as Publication[];
    };
    Promise.all([lire("events"), lire("announcements")])
      .then(([e, a]) => { if (actif) { setErreur(false); setListe([...e, ...a].sort((x, y) => +new Date(y.created_at) - +new Date(x.created_at))); } })
      .catch(() => { if (actif) setErreur(true); });
    return () => { actif = false; };
  }, [region, version, essai]);

  const jour = (d?: string | null) => { const x = d ? new Date(d) : null; return x && !isNaN(+x) ? x.toLocaleDateString(localeDate(), { day: "numeric", month: "long", year: "numeric" }) : ""; };

  if (erreur) return <ErreurChargement visible onRetry={() => setEssai((n) => n + 1)} />;
  if (!liste.length) return null;
  return (
    <section className="mb-6">
      <h2 className="text-xl font-semibold text-gray-900 mb-3">📢 {tr("Événements et annonces")}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {liste.map((p) => {
          const d = p.details || {};
          const evenement = p.type === "event";
          return (
            <article key={`${p.type}-${p.id}`} className={`bg-white rounded-lg border-l-4 border border-gray-200 p-4 ${evenement ? "border-l-green-500" : "border-l-purple-500"}`}>
              <h3 className="font-semibold text-gray-900 break-words">{evenement ? "📅" : "📢"} {p.title}
                {(d.priority === "urgent" || d.priority === "high") && <span className="ml-2 px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-xs">{tr("Urgent")}</span>}
              </h3>
              {evenement && (
                <p className="text-sm text-gray-700 mt-1">{[jour(p.date), d.time, d.location && `📍 ${d.location}`, Number(d.maxParticipants) > 0 && tr("{n} places", { n: Number(d.maxParticipants) })].filter(Boolean).join(" · ")}</p>
              )}
              {p.content && <p className="text-sm text-gray-600 mt-2 whitespace-pre-wrap break-words">{p.content}</p>}
              <p className="text-xs text-gray-500 mt-2">{[p.auteur_nom, jour(p.created_at)].filter(Boolean).join(" · ")}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
