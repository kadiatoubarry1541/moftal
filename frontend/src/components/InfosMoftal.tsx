import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/useI18n";
import { useTraduction } from "../i18n/traduction";

// Les renseignements de Moftal (pied de page) : nom, devise, e-mail, téléphone,
// conditions et confidentialité. Les mêmes partout : dans le pied de page du site
// et dans la fenêtre « Aide » du profil.
export function InfosMoftal({ extra }: { extra?: ReactNode }) {
  const { t } = useI18n();
  const { tr } = useTraduction();
  return (
    <div className="mx-auto px-6 text-center space-y-0">
      <p className="text-gray-300 text-[9px] leading-tight">
        <span style={{ color: "#22a722" }} className="font-bold inline-flex items-center gap-[3px] align-middle">
          <span style={{ background: "white", borderRadius: 4, padding: 1.5, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <img src="/logo-moftal.svg" alt="" width={9} height={9} style={{ display: "block", objectFit: "contain" }} />
          </span>
          {t('footer.copy').replace('{year}', String(new Date().getFullYear())).replace('©', '').trim()}
        </span>
        {" · "}{t('footer.tagline')}
        <br />
        {t('footer.system')}
      </p>
      <p className="leading-tight">
        <a href="mailto:support@moftal.com" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
          Contact : support@moftal.com
        </a>
        {" · "}
        <a href="tel:+224625326037" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
          Tél : +224 625 32 60 37
        </a>
      </p>
      <div className="relative flex justify-center">
        <Link to="/conditions-utilisation" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
          {t('footer.conditions')}
        </Link>
        <span className="text-gray-400 text-[9px]">{" · "}</span>
        <Link to="/politique-confidentialite" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
          {t('footer.privacy')}
        </Link>
        <span className="text-gray-400 text-[9px]">{" · "}</span>
        <Link to="/mentions-legales" className="text-gray-400 hover:text-white text-[9px] underline transition-colors">
          {tr("Mentions légales")}
        </Link>
        {extra}
      </div>
    </div>
  );
}
