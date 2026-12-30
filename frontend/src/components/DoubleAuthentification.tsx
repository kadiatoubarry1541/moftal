import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { trHors, useTraduction } from "../i18n/traduction";
import { config } from "../config/api";

// Double authentification de l'administrateur : après le mot de passe, un code à
// 6 chiffres donné par une application d'authentification du téléphone, ou un
// code de secours. Tout est vérifié et enregistré par le serveur.

type Reponse = {
  success: boolean; message?: string; disponible?: boolean; active?: boolean; codesRestants?: number;
  secret?: string; uri?: string; codes?: string[]; token?: string;
};

async function appel(chemin: string, corps?: Record<string, string>): Promise<Reponse> {
  try {
    const r = await fetch(`${config.API_BASE_URL}/auth/double-auth${chemin}`, {
      method: corps ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
    });
    const d = await r.json().catch(() => ({}));
    return { ...d, success: r.ok && !!d.success };
  } catch {
    return { success: false, message: "Serveur inaccessible. Réessayez dans quelques instants." };
  }
}

export function DoubleAuthentification({ onClose }: { onClose: () => void }) {
  const { tr } = useTraduction();
  const [etat, setEtat] = useState<Reponse | null>(null);
  const [cle, setCle] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [notes, setNotes] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState("");
  const [info, setInfo] = useState("");
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const r = await appel("");
    if (r.success) setEtat(r);
    else setErreur(trHors(r.message || "Une erreur est survenue. Réessayez."));
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const agir = async (chemin: string, corps: Record<string, string>, ensuite: (r: Reponse) => void) => {
    setEnCours(true); setErreur(""); setInfo("");
    const r = await appel(chemin, corps);
    setEnCours(false);
    if (!r.success) { setErreur(trHors(r.message || "Une erreur est survenue. Réessayez.")); return; }
    if (r.token) {
      localStorage.setItem("token", r.token);
      try {
        const s = JSON.parse(localStorage.getItem("session_user") || "null");
        if (s) localStorage.setItem("session_user", JSON.stringify({ ...s, token: r.token }));
      } catch { /* session illisible : le jeton suffit */ }
    }
    setPassword(""); setCode("");
    ensuite(r);
  };
  const montrerCodes = (r: Reponse) => { setCle(null); setNotes(false); setCodes(r.codes || []); charger(); };

  const copier = async (texte: string) => {
    try { await navigator.clipboard.writeText(texte); setErreur(""); setInfo(tr("Copié.")); }
    catch { setErreur(tr("La copie n'a pas marché : recopiez à la main.")); }
  };

  // Tant que les codes ne sont pas notés, on ne ferme pas la fenêtre par erreur
  const fermable = !enCours && (!codes || notes);
  const champ = "w-full px-3 py-2 border border-gray-300 rounded-lg text-base text-slate-800 bg-white focus:ring-2 focus:ring-blue-500";
  const bouton = "w-full min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50";
  const boutonClair = "w-full min-h-[44px] px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium disabled:opacity-50";

  const champMotDePasse = (
    <label className="block text-sm font-medium text-gray-700">{tr("Votre mot de passe")}
      <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`mt-1 ${champ}`} />
    </label>
  );
  const champCode = (secours: boolean) => (
    <label className="block text-sm font-medium text-gray-700">{secours ? tr("Code à 6 chiffres ou code de secours") : tr("Code à 6 chiffres")}
      <input inputMode={secours ? "text" : "numeric"} autoComplete="one-time-code" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} className={`mt-1 ${champ}`} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/50" onClick={() => fermable && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-double-auth" className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h3 id="titre-double-auth" className="text-lg font-semibold text-slate-800">🔐 {tr("Double authentification")}</h3>

        {codes ? (
          <>
            <p className="text-sm font-semibold text-green-700">{tr("La double authentification est active.")}</p>
            <p className="text-sm text-slate-700">{tr("Notez ces codes de secours sur un papier. Ils ne seront plus jamais affichés. Chaque code marche une seule fois, si vous perdez votre téléphone.")}</p>
            <ul className="grid grid-cols-2 gap-2 font-mono text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">
              {codes.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <button type="button" className={boutonClair} onClick={() => copier(codes.join("\n"))}>{tr("Copier les codes")}</button>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} className="w-5 h-5" />
              {tr("J'ai noté mes codes de secours")}
            </label>
          </>
        ) : cle ? (
          <>
            <p className="text-sm text-slate-700">{tr("1. Installez une application d'authentification sur votre téléphone.")}</p>
            <p className="text-sm text-slate-700">{tr("2. Scannez ce dessin avec elle. Si vous êtes déjà sur ce téléphone, touchez le bouton ou recopiez la clé.")}</p>
            <div className="flex justify-center bg-white p-3"><QRCodeSVG value={cle.uri} size={180} level="M" marginSize={2} /></div>
            <a href={cle.uri} className={`${boutonClair} flex items-center justify-center text-center`}>{tr("Ouvrir dans l'application d'authentification")}</a>
            <p className="font-mono text-sm break-all text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">{cle.secret.match(/.{1,4}/g)?.join(" ")}</p>
            <button type="button" className={boutonClair} onClick={() => copier(cle.secret)}>{tr("Copier la clé")}</button>
            <p className="text-sm text-slate-700">{tr("3. Écrivez le code à 6 chiffres qu'elle affiche.")}</p>
            {champCode(false)}
            <button type="button" className={bouton} disabled={enCours || code.replace(/\D/g, "").length !== 6} onClick={() => agir("/activer", { code }, montrerCodes)}>{tr("Activer")}</button>
          </>
        ) : etat?.disponible && etat.active ? (
          <>
            <p className="text-sm font-semibold text-green-700">{tr("La double authentification est active.")}</p>
            <p className="text-sm text-slate-700">{tr("Codes de secours restants : {n}", { n: String(etat.codesRestants ?? 0) })}</p>
            {champMotDePasse}
            {champCode(true)}
            <button type="button" className={bouton} disabled={enCours || !password || !code} onClick={() => agir("/codes", { password, code }, montrerCodes)}>{tr("Créer de nouveaux codes de secours")}</button>
            <button type="button" className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-sm font-semibold border border-red-200 disabled:opacity-50" disabled={enCours || !password || !code}
              onClick={() => { if (window.confirm(tr("Désactiver la double authentification ? Votre compte sera moins protégé."))) agir("/desactiver", { password, code }, () => { setInfo(tr("La double authentification est désactivée.")); charger(); }); }}>
              {tr("Désactiver")}
            </button>
          </>
        ) : etat?.disponible ? (
          <>
            <p className="text-sm text-slate-700">{tr("Même si quelqu'un vole votre mot de passe, il ne pourra pas entrer sans le code affiché sur votre téléphone.")}</p>
            <p className="text-sm text-slate-700">{tr("Vos autres appareils seront déconnectés.")}</p>
            {champMotDePasse}
            <button type="button" className={bouton} disabled={enCours || !password} onClick={() => agir("/preparer", { password }, (r) => setCle({ secret: r.secret || "", uri: r.uri || "" }))}>{tr("Commencer")}</button>
          </>
        ) : etat ? (
          <p className="text-sm text-slate-700">{tr("Réservé aux administrateurs.")}</p>
        ) : !erreur && (
          <div className="flex justify-center py-6"><div className="w-7 h-7 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" /></div>
        )}

        {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
        {info && <p role="status" className="text-sm text-green-700">{info}</p>}
        <button type="button" className={boutonClair} disabled={!fermable} onClick={onClose}>{tr("Fermer")}</button>
      </div>
    </div>
  );
}
