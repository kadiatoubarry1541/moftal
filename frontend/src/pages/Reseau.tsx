import { useNavigate } from 'react-router-dom';
import ProSection from '../components/ProSection';
import { useTraduction } from '../i18n/traduction';
import { useServicesIntegre } from '../components/ServicesIntegre';

export default function Reseau() {
  const navigate = useNavigate();
  const integre = useServicesIntegre();
  const { tr } = useTraduction();

  return (
    <div className="max-w-4xl mx-auto px-4 py-4">

      {!integre && (
      <button
        type="button"
        onClick={() => navigate('/services')}
        className="mb-4 inline-flex items-center gap-2 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg transition-colors text-sm border border-gray-200 whitespace-nowrap shrink-0"
      >
        {tr("← Retour")}
      </button>
      )}

      <div className="mb-6 flex items-center gap-3 rounded-2xl bg-purple-600 px-4 py-3 text-white shadow-md">
        <span className="text-3xl leading-none">🔗</span>
        <div>
          <h1 className="text-base font-bold leading-tight">{tr("Réseau")}</h1>
          <p className="text-xs text-purple-100 mt-0.5">
            {tr("Réseau professionnel — tous les prestataires disponibles")}
          </p>
        </div>
      </div>

      <p className="text-sm text-gray-600 mb-4">
        {tr("Retrouvez ici l'ensemble des")} <strong>{tr("professionnels approuvés")}</strong> {tr("du réseau. Filtrez par")}{' '}
        <strong>{tr("ville")}</strong>, <strong>{tr("quartier")}</strong> {tr("ou")} <strong>{tr("pays")}</strong>,
        {tr("puis cliquez sur")} <strong>{tr("« Prendre rendez-vous »")}</strong> {tr("pour les contacter.")}
      </p>

      {/* Réseau des imams : invocations et messages du vendredi */}
      <button
        type="button"
        onClick={() => navigate('/reseau-imam')}
        className="mb-6 w-full text-left bg-white rounded-xl border-l-4 border-purple-500 shadow-sm hover:shadow-md transition-all p-4 flex items-center gap-4"
      >
        <span className="text-3xl shrink-0" aria-hidden="true">🕌</span>
        <span className="flex-1 min-w-0">
          <span className="block text-base font-bold text-gray-900">{tr("Réseau des imams")}</span>
          <span className="block text-xs text-gray-500 mt-0.5">{tr("Les mosquées, les fidèles et le message du vendredi")}</span>
        </span>
        <span className="text-gray-400 text-xl shrink-0" aria-hidden="true">›</span>
      </button>

      <ProSection
        type="reseau"
        title={tr("Réseau")}
        icon="🔗"
        description={tr("Tous les professionnels du réseau disponibles dans votre région.")}
      />

    </div>
  );
}
