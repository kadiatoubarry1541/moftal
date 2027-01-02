import { useTraduction } from "../i18n/traduction";
import { IconeMessage } from './IconeMessage'
import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { getSocket } from "../services/socket";
import InstallAppButton from "./InstallAppButton";
import { appPlayInstallee } from "../utils/appMoftalInstallee";
import { chargerMessagesNonLus, EVENEMENT_MESSAGES_LUS } from "../utils/messagesNonLus";
import { texteCompteur } from "../utils/compteur";
import LogoArbreFamille from "./LogoArbreFamille";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  relatedId?: string;
  isRead: boolean;
  created_at: string;
}

const TYPE_ICONS: Record<string, string> = {
  appointment_accepted: "✅",
  appointment_rejected: "❌",
  appointment_cancelled: "❌",
  account_approved: "🎉",
  account_rejected: "🚫",
  new_appointment: "📅",
  friend_request: "👥",
  friend_precieux: "💎",
  couple_request: "💑",
  defi_invitation: "🏆",
  tree_request: "🌳",
  parent_request: "👨‍👩‍👧",
  sibling_request: "👫",
  famille_request: "🌳",
  death_report: "🕯️",
  death_report_result: "🕯️",
  fiche_enfant: "👶",
  email_error: "⚠️",
  general: "🔔"
};

const ACTION_TYPES = ["friend_request", "couple_request", "tree_request", "parent_request", "sibling_request", "famille_request", "death_report"];

function getNavigationPath({ type, message }: Pick<Notification, "type" | "message">): string | null {
  switch (type) {
    case "defi_invitation": return `/education?defi=${message.match(/défi n° (\d+)/)?.[1] ?? ""}`;
    case "appointment_accepted":
    case "appointment_rejected": return "/mes-rendez-vous";
    case "new_appointment":
    case "appointment_cancelled":
    case "account_approved":
    case "account_rejected": return "/mes-comptes-pro";
    case "friend_request": return "/famille/mes-amours?tab=requests";
    case "friend_precieux": return "/famille/mes-amours";
    case "couple_request": return "/couple";
    case "tree_request":
    case "parent_request":
    case "sibling_request":
    case "famille_request": return "/famille/parents";
    case "fiche_enfant": return "/famille/enfants";
    case "death_report": return "/admin?section=deces";
    case "death_report_result": return "/famille/moi/arbre";
    default: return null;
  }
}

function relativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "À l'instant";
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} j`;
  const weeks = Math.floor(days / 7);
  return `${weeks} sem`;
}

type EtatNotif = "granted" | "default" | "denied" | "unsupported";
const etatNotifications = (): EtatNotif =>
  !("Notification" in window) || !("serviceWorker" in navigator) ? "unsupported" : (Notification.permission as EtatNotif);

// demander : seulement après un geste (bouton) — Android ignore une demande automatique
async function setupPushNotifications(demander = false): Promise<boolean> {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return false;
  let permission = Notification.permission;
  if (permission === "default" && demander) permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const registration = await navigator.serviceWorker.ready;
  if (!registration.pushManager) return false;
  try {
    const token = localStorage.getItem("token");
    if (!token) return false;
    const res = await fetch(`${API_BASE}/api/push/vapid-key`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!data.success || !data.publicKey) return false;
    const applicationServerKey = urlBase64ToUint8Array(data.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    }
    const r = await fetch(`${API_BASE}/api/push/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(subscription.toJSON())
    });
    return r.ok;
  } catch { return false; }
}

// ─── Invitation à activer les notifications (au premier lancement) ──
// Quelques secondes après l'ouverture de Moftal, une seule fois par visite, au
// plus 3 fois en tout (tous les 2 jours au plus), et jamais le même jour que
// l'invitation à installer l'application. L'appui sur « Activer » est le geste
// que le téléphone exige pour demander l'autorisation.
const CLE_INVITATION_NOTIF = "invitationNotifications";
const MAX_INVITATIONS_NOTIF = 3;

function invitationNotifPossible() {
  try {
    if (sessionStorage.getItem(`${CLE_INVITATION_NOTIF}_vue`) === "1") return false;
    if (sessionStorage.getItem("installInvite_moftal_vue") === "1") return false;
    const etat = JSON.parse(localStorage.getItem(CLE_INVITATION_NOTIF) || "{}");
    if ((etat.n || 0) >= MAX_INVITATIONS_NOTIF) return false;
    return !etat.t || Date.now() - etat.t > 2 * 24 * 3600 * 1000;
  } catch { return false; }
}

function noterInvitationNotif() {
  try {
    sessionStorage.setItem(`${CLE_INVITATION_NOTIF}_vue`, "1");
    const etat = JSON.parse(localStorage.getItem(CLE_INVITATION_NOTIF) || "{}");
    localStorage.setItem(CLE_INVITATION_NOTIF, JSON.stringify({ n: (etat.n || 0) + 1, t: Date.now() }));
  } catch { /* ignore */ }
}

export function InvitationNotifications() {
  const { tr } = useTraduction()
  const [ouvert, setOuvert] = useState(false);
  const [etat, setEtat] = useState<"" | "en_cours" | "active" | "refuse" | "erreur">("");

  useEffect(() => {
    if (!localStorage.getItem("token") || etatNotifications() !== "default") return;
    if (window.location.hostname.startsWith("gestions.")) return;
    const minuterie = setTimeout(() => {
      // Vérifié au dernier moment : l'invitation à installer a pu s'ouvrir entre-temps
      if (!invitationNotifPossible() || etatNotifications() !== "default") return;
      noterInvitationNotif();
      setOuvert(true);
    }, 6000);
    return () => clearTimeout(minuterie);
  }, []);

  if (!ouvert) return null;

  const activer = async () => {
    setEtat("en_cours");
    const ok = await setupPushNotifications(true);
    const permission = etatNotifications();
    if (ok) { setEtat("active"); setTimeout(() => setOuvert(false), 1800); }
    else if (permission === "denied") setEtat("refuse");
    else if (permission === "granted") setEtat("erreur");
    else setEtat("");
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9998, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}
      onClick={e => { if (e.target === e.currentTarget) setOuvert(false); }}>
      <div style={{ background: "white", borderRadius: "24px 24px 0 0", padding: "26px 24px 34px", width: "100%", maxWidth: 480, boxShadow: "0 -8px 40px rgba(0,0,0,0.22)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: "#ecfdf5", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, flexShrink: 0 }}>🔔</div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#0f172a" }}>{tr("Ne manquez aucun message")}</div>
            <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.5 }}>{tr("Moftal vous prévient de vos nouveaux messages et demandes, même quand l'application est fermée.")}</div>
          </div>
        </div>
        {etat === "active" ? (
          <p style={{ fontSize: 14, fontWeight: 700, color: "#166534", margin: "4px 0 12px" }}>{tr("✅ C'est activé : vous serez prévenu(e) de vos nouveaux messages.")}</p>
        ) : etat === "refuse" ? (
          <p style={{ fontSize: 13, color: "#334155", lineHeight: 1.6, margin: "4px 0 12px" }}>
            {tr("Les notifications sont bloquées sur ce téléphone. Pour les activer :")}{" "}<strong>{tr("Paramètres")}</strong>{" "}{tr("du téléphone →")}{" "}<strong>{tr("Applications")}</strong> → <strong>Moftal</strong>{" "}{tr("(ou Chrome) →")}{" "}<strong>{tr("Notifications")}</strong>{" "}{tr("→ Autoriser.")}
          </p>
        ) : etat === "erreur" ? (
          <p style={{ fontSize: 13, color: "#b91c1c", margin: "4px 0 12px" }}>{tr("L'activation n'a pas abouti (connexion ?). Réessayez depuis la cloche 🔔.")}</p>
        ) : (
          <button onClick={activer} disabled={etat === "en_cours"}
            style={{ width: "100%", padding: 14, background: "#16a34a", color: "white", border: "none", borderRadius: 14, fontSize: 15, fontWeight: 800, cursor: "pointer", marginBottom: 10, opacity: etat === "en_cours" ? 0.75 : 1 }}>
            {etat === "en_cours" ? tr("⏳ Activation…") : tr("🔔 Activer les notifications")}
          </button>
        )}
        <button onClick={() => setOuvert(false)}
          style={{ width: "100%", padding: 12, background: "#f1f5f9", color: "#334155", border: "none", borderRadius: 14, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
          {etat === "active" || etat === "refuse" || etat === "erreur" ? tr("Fermer") : tr("Plus tard")}
        </button>
      </div>
    </div>
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

interface PanelPos { top: number; right: number; width: number; }

function isMainAppInstalled(): boolean {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone || localStorage.getItem("mainAppInstalled") === "1" || !!appPlayInstallee();
}

export default function NotificationBell() {
  const { tr } = useTraduction()
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // Messages non lus (bouton 💬) : aussi annoncés dans la cloche
  const [messagesNonLus, setMessagesNonLus] = useState(0);
  const [etatNotif, setEtatNotif] = useState<EtatNotif>(etatNotifications);
  const [open, setOpen] = useState(false);
  // L'installation de l'application compte comme "1 message en attente" tant
  // qu'elle n'est pas faite — pour qu'on ne la rate jamais, comme un vrai
  // message plutôt qu'un simple bandeau qu'on peut ignorer.
  const [appInstalled, setAppInstalled] = useState(true);

  useEffect(() => {
    setAppInstalled(isMainAppInstalled());
    const onInstalled = () => setAppInstalled(true);
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);
  const [panelPos, setPanelPos] = useState<PanelPos>({ top: 60, right: 8, width: 380 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const computePos = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const maxW = Math.min(window.innerWidth - 16, 400);
    const rightOffset = Math.max(8, window.innerWidth - rect.right);
    const leftEdge = window.innerWidth - rightOffset - maxW;
    const finalRight = leftEdge < 8 ? 8 : rightOffset;
    const maxH = window.innerHeight - rect.bottom - 12;
    setPanelPos({ top: rect.bottom + 6, right: finalRight, width: maxW });
    if (panelRef.current) {
      panelRef.current.style.maxHeight = `${Math.max(200, maxH)}px`;
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    loadNotifications();
    const chargerMessages = () => { chargerMessagesNonLus().then(n => { if (n) setMessagesNonLus(n.total); }); };
    chargerMessages();
    const interval = setInterval(() => { loadUnreadCount(); chargerMessages(); }, 30000);
    window.addEventListener(EVENEMENT_MESSAGES_LUS, chargerMessages);
    // Jamais de demande automatique : seulement par le bouton « Activer les notifications »
    setupPushNotifications(false).finally(() => setEtatNotif(etatNotifications()));
    const socket = getSocket();
    socket.on("new-notification", (notif: Notification) => {
      setNotifications(prev => [notif, ...prev]);
      setUnreadCount(c => c + 1);
      // La notification du téléphone arrive par le service worker (push) ; ici,
      // application ouverte : petite vibration + bandeau dans l'application.
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* non pris en charge */ }
      toast(
        (t) => (
          <div className="flex gap-3 items-start cursor-pointer" onClick={() => {
            toast.dismiss(t.id);
            const path = getNavigationPath(notif);
            if (path) navigate(path);
          }}>
            <span className="text-2xl flex-shrink-0">{notif.type === "tree_request" ? <LogoArbreFamille size={30} /> : (TYPE_ICONS[notif.type] || "🔔")}</span>
            <div>
              <p className="font-bold text-sm text-gray-900">{notif.title}</p>
              <p className="text-sm text-gray-700 mt-0.5 leading-relaxed">{notif.message}</p>
              {getNavigationPath(notif) && (
                <p className="text-xs text-blue-600 font-semibold mt-1">{tr("Appuyer pour voir →")}</p>
              )}
            </div>
          </div>
        ),
        { duration: 6000, style: { maxWidth: 380, padding: "14px 16px", background: "#fff", boxShadow: "0 8px 32px rgba(0,0,0,0.18)" } }
      );
    });
    return () => { clearInterval(interval);
      window.removeEventListener(EVENEMENT_MESSAGES_LUS, chargerMessages); socket.off("new-notification"); };
  }, [navigate, tr]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        btnRef.current && !btnRef.current.contains(e.target as Node)
      ) setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const handleOpen = () => {
    if (!open) {
      computePos();
      loadNotifications();
    }
    setOpen(v => !v);
  };

  const loadNotifications = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/notifications`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch { /* silently fail */ }
  };

  const loadUnreadCount = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/notifications/unread-count`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setUnreadCount(data.count || 0);
    } catch { /* silently fail */ }
  };

  const markAllRead = async () => {
    try {
      const token = localStorage.getItem("token");
      await fetch(`${API_BASE}/api/notifications/mark-all-read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      setUnreadCount(0);
      setNotifications(n => n.map(notif => ({ ...notif, isRead: true })));
    } catch { /* silently fail */ }
  };

  const handleNotifClick = async (notif: Notification) => {
    if (!notif.isRead) {
      try {
        const token = localStorage.getItem("token");
        await fetch(`${API_BASE}/api/notifications/mark-read/${notif.id}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` }
        });
        setNotifications(n => n.map(x => x.id === notif.id ? { ...x, isRead: true } : x));
        setUnreadCount(c => Math.max(0, c - 1));
      } catch { /* silently fail */ }
    }
    const path = getNavigationPath(notif);
    if (path) { setOpen(false); navigate(path); }
  };

  const newNotifs = notifications.filter(n => !n.isRead);
  const oldNotifs = notifications.filter(n => n.isRead);
  // « Activer les notifications » compte comme 1 en attente, comme l'installation
  const displayCount = unreadCount + messagesNonLus + (appInstalled ? 0 : 1) + (etatNotif === "default" ? 1 : 0);

  return (
    <>
      <button
        ref={btnRef}
        onClick={handleOpen}
        className="relative min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-full hover:bg-gray-100 transition-colors"
        aria-label={tr("Notifications")}
      >
        {/* Icône cloche SVG nette */}
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
        {displayCount > 0 && (
          <span className="absolute top-0 -right-1 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] ring-2 ring-white font-bold text-white bg-red-500 rounded-full leading-none">
            {texteCompteur(displayCount)}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            top: panelPos.top,
            right: panelPos.right,
            width: panelPos.width,
            zIndex: 99999,
            maxHeight: "80vh",
            boxShadow: "0 8px 40px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.12)",
            border: "1px solid rgba(0,0,0,0.09)",
            borderRadius: "16px",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            background: "#fff",
          }}
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between px-5 pt-5 pb-3 bg-white border-b border-gray-100 flex-shrink-0 gap-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setOpen(false)}
                aria-label={tr("Fermer les notifications")}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors flex-shrink-0"
              >
                <svg className="w-4 h-4 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h3 className="text-xl font-extrabold text-gray-900 tracking-tight">{tr("Notifications")}</h3>
            </div>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="text-sm text-blue-600 hover:text-blue-700 font-semibold px-3 py-1.5 rounded-xl hover:bg-blue-50 transition-colors"
              >
                {tr("Tout marquer lu")}
              </button>
            )}
          </div>

          {etatNotif === "default" && (
            <button
              onClick={() => { setupPushNotifications(true).finally(() => setEtatNotif(etatNotifications())); }}
              className="flex items-center gap-3 px-5 py-3 bg-blue-50 border-b border-blue-100 text-left hover:bg-blue-100 transition-colors flex-shrink-0"
            >
              <span className="text-2xl">🔔</span>
              <span className="flex-1">
                <span className="block text-sm font-bold text-blue-900">{tr("Activer les notifications")}</span>
                <span className="block text-xs text-blue-700">{tr("Soyez prévenu(e) de chaque nouveau message, même application fermée")}</span>
              </span>
            </button>
          )}
          {etatNotif === "denied" && (
            <div className="px-5 py-3 bg-amber-50 border-b border-amber-100 text-xs text-amber-900 flex-shrink-0">
              <strong>{tr("🔕 Notifications bloquées sur ce téléphone.")}</strong>{" "}{tr("Pour les recevoir : Paramètres du téléphone → Applications → Moftal → Notifications → Autoriser.")}
            </div>
          )}
          {messagesNonLus > 0 && (
            <button
              onClick={() => { setOpen(false); window.dispatchEvent(new Event("ouvrir-messagerie")); }}
              className="flex items-center gap-3 px-5 py-3 bg-emerald-50 border-b border-emerald-100 text-left hover:bg-emerald-100 transition-colors flex-shrink-0"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-r from-emerald-500 to-sky-500 text-white flex items-center justify-center flex-shrink-0"><IconeMessage taille={22} /></span>
              <span className="flex-1 text-sm font-bold text-emerald-900">
                {tr(messagesNonLus > 1 ? "{n} nouveaux messages" : "{n} nouveau message", { n: messagesNonLus })}
              </span>
              <span className="text-xs font-semibold text-emerald-700">{tr("Ouvrir ›")}</span>
            </button>
          )}

          {/* Installer l'application — proposé en haut du panneau plutôt que dans le bandeau du haut */}
          <InstallAppButton variant="banner" />

          {/* Liste scrollable */}
          <div className="overflow-y-auto flex-1 bg-white">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-4">
                <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                  </svg>
                </div>
                <p className="text-base font-bold text-gray-700">{tr("Aucune notification")}</p>
                <p className="text-sm text-gray-400 mt-1 text-center">{tr("Vous êtes à jour !")}</p>
              </div>
            ) : (
              <>
                {newNotifs.length > 0 && (
                  <div>
                    <p className="px-5 pt-4 pb-1 text-[13px] font-bold text-gray-500 uppercase tracking-wider">{tr("Nouveaux")}</p>
                    {newNotifs.map(n => (
                      <NotifItem
                        key={n.id}
                        notif={n}
                        onNavigate={handleNotifClick}
                        navigate={navigate}
                        setOpen={setOpen}
                        setNotifications={setNotifications}
                        setUnreadCount={setUnreadCount}
                      />
                    ))}
                  </div>
                )}
                {oldNotifs.length > 0 && (
                  <div>
                    <p className="px-5 pt-4 pb-1 text-[13px] font-bold text-gray-500 uppercase tracking-wider">{tr("Plus tôt")}</p>
                    {oldNotifs.map(n => (
                      <NotifItem
                        key={n.id}
                        notif={n}
                        onNavigate={handleNotifClick}
                        navigate={navigate}
                        setOpen={setOpen}
                        setNotifications={setNotifications}
                        setUnreadCount={setUnreadCount}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

interface NotifItemProps {
  notif: Notification;
  onNavigate: (n: Notification) => void;
  navigate: ReturnType<typeof useNavigate>;
  setOpen: (v: boolean) => void;
  setNotifications: React.Dispatch<React.SetStateAction<Notification[]>>;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
}

function NotifItem({ notif, onNavigate, navigate, setOpen, setNotifications, setUnreadCount }: NotifItemProps) {
  const { tr } = useTraduction()
  const hasAction = ACTION_TYPES.includes(notif.type);
  const hasNav = !!getNavigationPath(notif);

  const handleAccept = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const token = localStorage.getItem("token");
      await fetch(`${API_BASE}/api/notifications/mark-read/${notif.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(n => n.map(x => x.id === notif.id ? { ...x, isRead: true } : x));
      setUnreadCount(c => Math.max(0, c - 1));
    } catch { /* silently fail */ }
    const path = getNavigationPath(notif);
    if (path) { setOpen(false); navigate(path); }
  };

  const handleDismiss = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const token = localStorage.getItem("token");
      await fetch(`${API_BASE}/api/notifications/mark-read/${notif.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(n => n.map(x => x.id === notif.id ? { ...x, isRead: true } : x));
      setUnreadCount(c => Math.max(0, c - 1));
    } catch { /* silently fail */ }
  };

  return (
    <div
      onClick={() => hasNav && onNavigate(notif)}
      className={`flex gap-3 px-4 py-3 transition-colors ${
        !notif.isRead ? "bg-blue-50" : "bg-white"
      } ${hasNav ? "cursor-pointer hover:bg-gray-50" : ""}`}
    >
      {/* Icône ronde */}
      <div className="flex-shrink-0 relative mt-0.5">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center text-2xl ${!notif.isRead ? "bg-blue-100" : "bg-gray-100"}`}>
          {notif.type === "tree_request" ? <LogoArbreFamille size={36} /> : (TYPE_ICONS[notif.type] || "🔔")}
        </div>
        {!notif.isRead && (
          <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-blue-500 rounded-full border-2 border-white" />
        )}
      </div>

      {/* Contenu texte */}
      <div className="flex-1 min-w-0">
        <p className="text-[14px] leading-snug font-bold text-gray-900">{notif.title}</p>
        <p className="text-[13px] leading-relaxed text-gray-600 mt-0.5 break-words">{notif.message}</p>
        <p className={`text-[12px] font-semibold mt-1 ${notif.isRead ? "text-gray-400" : "text-blue-500"}`}>
          {relativeTime(notif.created_at)}
        </p>

        {/* Boutons action */}
        {hasAction && !notif.isRead && (
          <div className="flex flex-wrap gap-2 mt-2.5">
            <button
              onClick={handleAccept}
              className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition-colors"
            >
              {notif.type === "friend_request" ? tr("Confirmer") : tr("Accepter")}
            </button>
            <button
              onClick={handleDismiss}
              className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-sm font-bold rounded-xl transition-colors"
            >
              {notif.type === "friend_request" ? tr("Supprimer") : tr("Refuser")}
            </button>
          </div>
        )}
      </div>

      {/* Point bleu à droite si non lu */}
      {!notif.isRead && !hasAction && (
        <div className="flex-shrink-0 flex items-center">
          <div className="w-2.5 h-2.5 bg-blue-500 rounded-full" />
        </div>
      )}
    </div>
  );
}
