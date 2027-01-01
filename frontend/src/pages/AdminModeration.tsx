import { trHors, origine } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";

interface FlaggedItem {
  source: string;
  deleteId: string;
  field?: string;
  index?: number;
  album?: string;
  uploaderNumeroH: string;
  uploaderName: string;
  familyName?: string;
  label: string;
  reason: string;
  preview: string;
}

interface ScanResult {
  total: number;
  scanned: number;
  flaggedCount: number;
  flagged: FlaggedItem[];
}

type ScanSource = "gallery" | "users" | "problems";

const SOURCE_LABELS: Record<string, string> = {
  family_gallery: "Galerie familiale",
  problem_media: "Média santé",
  user_photo: "Photo de profil",
  user_field: "Photo famille",
  user_children: "Photo enfant",
  user_album: "Album privé",
};

export default function AdminModeration() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const API = (config.API_BASE_URL || "http://localhost:5002/api");

  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selectedSources, setSelectedSources] = useState<ScanSource[]>(["gallery", "users", "problems"]);

  const token = localStorage.getItem("token");
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const getItemKey = (item: FlaggedItem) =>
    `${item.source}-${item.deleteId}-${item.field || ""}-${item.index ?? ""}-${item.album || ""}`;

  const toggleSource = (src: ScanSource) => {
    setSelectedSources(prev =>
      prev.includes(src) ? prev.filter(s => s !== src) : [...prev, src]
    );
  };

  const startScan = async () => {
    if (selectedSources.length === 0) {
      setError(tr("Choisissez au moins un endroit à contrôler."));
      return;
    }
    setScanning(true);
    setResult(null);
    setError(null);
    setDeleted(new Set());

    try {
      const params = new URLSearchParams({ sources: selectedSources.join(",") });
      const res = await fetch(`${API}/admin/moderation/scan?${params}`, { headers });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(trHors(data.message || "Erreur lors du scan"));
      }
      setResult(data);
    } catch (err) {
      setError(trHors((err as Error).message || "Erreur réseau"));
    } finally {
      setScanning(false);
    }
  };

  const deleteImage = async (item: FlaggedItem) => {
    const key = getItemKey(item);
    setDeleting(key);
    try {
      const res = await fetch(`${API}/admin/moderation/delete`, {
        method: "DELETE",
        headers,
        body: JSON.stringify({
          source: item.source,
          deleteId: item.deleteId,
          field: item.field,
          index: item.index,
          album: item.album,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(trHors(data.message || "Erreur suppression"));
      setDeleted(prev => new Set([...prev, key]));
    } catch (err) {
      alert(trHors((err as Error).message || "Suppression échouée"));
    } finally {
      setDeleting(null);
    }
  };

  const visibleFlagged = result?.flagged.filter(item => !deleted.has(getItemKey(item))) ?? [];

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-red-700 to-red-900 text-white px-6 py-5 flex items-center gap-4">
        <button onClick={() => navigate("/admin")} className="text-white/80 hover:text-white transition-colors whitespace-nowrap shrink-0">
          {tr("← Retour Admin")}
        </button>
        <div>
          <h1 className="text-2xl font-bold">{tr("🔍 Contrôle IA des photos et vidéos")}</h1>
          <p className="text-red-200 text-sm mt-0.5">
            {tr("Trouve automatiquement les images de nudité")}
          </p>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">

        {/* Panneau de contrôle */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">{tr("⚙️ Réglages du contrôle")}</h2>

          <div className="flex flex-wrap gap-3 mb-6">
            {(["gallery", "users", "problems"] as ScanSource[]).map(src => {
              const labels: Record<ScanSource, string> = {
                gallery: "🖼️ Galerie familiale partagée",
                users: "👤 Photos de profil et famille",
                problems: "🏥 Médias santé"
              };
              const active = selectedSources.includes(src);
              return (
                <button
                  key={src}
                  onClick={() => toggleSource(src)}
                  className={`px-4 py-2 rounded-full text-sm font-medium border transition-all ${
                    active
                      ? "bg-red-600 text-white border-red-600"
                      : "bg-white text-gray-600 border-gray-300 hover:border-red-400"
                  }`}
                >
                  {tr(labels[src])}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={startScan}
              disabled={scanning}
              className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {scanning ? (
                <>
                  <span className="animate-spin">⏳</span>{" "}{tr("Analyse en cours…")}
                </>
              ) : (
                <>{tr("🔍 Lancer le contrôle IA")}</>
              )}
            </button>

            {result && (
              <span className="text-sm text-gray-500">
                {tr(result.scanned > 1 ? "{n} images" : "{n} image", { n: result.scanned })}{" "}{tr("analysée(s)")}{result.scanned > 1 ? "s" : ""} —{" "}
                <strong className={result.flaggedCount > 0 ? "text-red-600" : "text-green-600"}>
                  {tr(result.flaggedCount > 1 ? "{n} signalées" : "{n} signalée", { n: result.flaggedCount })}
                </strong>
              </span>
            )}
          </div>

          {scanning && (
            <div className="mt-4 flex items-center gap-3 text-sm text-gray-500">
              <div className="flex space-x-1">
                <div className="w-2 h-2 bg-red-500 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <div className="w-2 h-2 bg-red-500 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <div className="w-2 h-2 bg-red-500 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
              {tr("L'IA analyse toutes les images… cela peut prendre quelques minutes.")}
            </div>
          )}
        </div>

        {/* Erreur */}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 flex items-start gap-3">
            <span className="text-2xl">⚠️</span>
            <div>
              <p className="font-semibold">{tr("Erreur")}</p>
              <p className="text-sm mt-1">{trHors(error)}</p>
            </div>
          </div>
        )}

        {/* Résultats : aucune image suspecte */}
        {result && result.flaggedCount === 0 && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-8 text-center">
            <div className="text-5xl mb-3">✅</div>
            <h3 className="text-xl font-semibold text-green-800">{tr("Aucune image suspecte détectée")}</h3>
            <p className="text-green-600 mt-1 text-sm">
              {tr(result.scanned > 1 ? "{n} images" : "{n} image", { n: result.scanned })}{" "}{tr("analysée(s)")}{result.scanned > 1 ? "s" : ""}{" "}{tr("— tout est conforme.")}
            </p>
          </div>
        )}

        {/* Résultats : images flaggées */}
        {visibleFlagged.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-red-700">
                🚨 {tr(visibleFlagged.length > 1 ? "{n} images" : "{n} image", { n: visibleFlagged.length })}{" "}{tr("inappropriée(s)")}{tr(visibleFlagged.length > 1 ? "{n} détectées" : "{n} détectée", { n: visibleFlagged.length > 1 ? "s" : "" })}
              </h2>
              <span className="text-xs text-gray-400">
                {tr(deleted.size > 1 ? "{n} supprimées" : "{n} supprimée", { n: deleted.size })}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleFlagged.map(item => {
                const key = getItemKey(item);
                const isDeleting = deleting === key;
                const isVideo = item.preview?.startsWith("data:video/") || false;

                return (
                  <div
                    key={key}
                    className="bg-white rounded-2xl shadow-sm border border-red-100 overflow-hidden"
                  >
                    {/* Aperçu image */}
                    <div className="relative bg-gray-900 h-48 flex items-center justify-center">
                      {isVideo ? (
                        <div className="text-white text-center">
                          <div className="text-4xl mb-2">🎥</div>
                          <p className="text-sm text-gray-300">{tr("Vidéo — aperçu non disponible")}</p>
                        </div>
                      ) : item.preview ? (
                        <img
                          src={item.preview}
                          alt={tr("Contenu signalé")}
                          className="h-full w-full object-cover opacity-70"
                          onError={e => {
                            (e.target as HTMLImageElement).style.display = "none";
                          }}
                        />
                      ) : (
                        <div className="text-gray-400 text-sm">{tr("Aperçu indisponible")}</div>
                      )}
                      {/* Badge source */}
                      <span className="absolute top-2 left-2 bg-black/60 text-white text-xs px-2 py-1 rounded-full">
                        {SOURCE_LABELS[item.source] || item.source}
                      </span>
                      {/* Badge NSFW */}
                      <span className="absolute top-2 right-2 bg-red-600 text-white text-xs font-bold px-2 py-1 rounded-full">
                        {tr("NSFW")}
                      </span>
                    </div>

                    {/* Infos */}
                    <div className="p-4">
                      <p className="text-sm font-semibold text-gray-800 truncate">{tr(item.label)}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {tr("Publié par :")}{" "}<strong>{item.uploaderName}</strong>
                        {item.familyName && <>{" "}{tr("— Famille :")}{" "}<strong>{item.familyName}</strong></>}
                      </p>
                      <p className="text-xs text-red-500 mt-1">🤖 {item.reason}</p>

                      <button
                        onClick={() => deleteImage(item)}
                        disabled={isDeleting}
                        className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isDeleting ? (
                          <><span className="animate-spin">⏳</span>{" "}{tr("Suppression…")}</>
                        ) : (
                          <>{tr("🗑️ Supprimer cette image")}</>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Info : tout supprimé */}
        {result && result.flaggedCount > 0 && visibleFlagged.length === 0 && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-6 text-center">
            <div className="text-4xl mb-2">✅</div>
            <p className="font-semibold text-green-800">
              {tr("Toutes les images signalées ont été supprimées.")}
            </p>
          </div>
        )}

        {/* Info technologie */}
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-700">
          {tr("ℹ️ Contrôle automatique et gratuit, fiable à environ 93 % : vérifiez toujours l'image avant de supprimer.")}
        </div>

        {error && origine(error).includes("HF_TOKEN") && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-sm text-yellow-800">
            <strong>{tr("⚠️ Clé du contrôle manquante :")}</strong>{" "}{tr("demandez au technicien d'ajouter HF_TOKEN dans la configuration du serveur, puis de le relancer.")}
          </div>
        )}
      </div>
    </div>
  );
}