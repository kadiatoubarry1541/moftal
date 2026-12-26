import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import BoutonRetour from "../components/BoutonRetour";
import { useTraduction } from "../i18n/traduction";

function Section({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
      <h2 className="font-bold text-gray-800 text-base mb-3">{titre}</h2>
      <div className="text-sm text-gray-700 leading-relaxed space-y-2">{children}</div>
    </section>
  );
}

export default function MentionsLegales() {
  const { tr } = useTraduction();
  return (
    <div className="min-h-screen" style={{ background: "#f8f9ff" }}>
      <div className="relative w-full py-10 px-4 text-center" style={{ background: "linear-gradient(135deg,#1e3a5f,#2563eb)" }}>
        <BoutonRetour forme="fleche" secours="/" className="absolute top-3 left-2" />
        <h1 className="text-white font-black text-2xl sm:text-3xl">{tr("Mentions légales")}</h1>
      </div>
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <Section titre={tr("Éditeur du site")}>
          <p>{tr("Moftal est exploité par son fondateur, entrepreneur individuel enregistré en République de Guinée (RCCM Conakry), également responsable de la publication.")}</p>
          <p>{tr("E-mail :")} <a className="underline" href="mailto:support@moftal.com">support@moftal.com</a></p>
          <p>{tr("Téléphone :")} <a className="underline" href="tel:+224625326037">+224 625 32 60 37</a></p>
        </Section>
        <Section titre={tr("Hébergement")}>
          <p>{tr("Le site, le serveur et la base de données sont hébergés hors de Guinée, par des hébergeurs professionnels. Leur nom et leur adresse sont donnés sur simple demande à support@moftal.com.")}</p>
        </Section>
        <Section titre={tr("Contenus et propriété")}>
          <p>{tr("Le nom, le logo et les pages de Moftal appartiennent à leur éditeur. Les textes, photos et vidéos publiés par les membres restent leur propriété.")}</p>
          <p>{tr("Pour signaler un contenu illégal ou qui vous porte atteinte, écrivez-nous : nous l'examinons et le retirons si nécessaire.")}</p>
        </Section>
        <Section titre={tr("Données personnelles")}>
          <p>{tr("Vos droits et la façon dont vos données sont utilisées sont expliqués dans nos pages :")}</p>
          <p><Link className="underline" to="/politique-confidentialite">{tr("Politique de Confidentialité")}</Link> · <Link className="underline" to="/conditions-utilisation">{tr("Conditions Générales d'Utilisation")}</Link></p>
        </Section>
      </div>
    </div>
  );
}
