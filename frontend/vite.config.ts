import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, loadEnv, transformWithEsbuild, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import viteCompression from "vite-plugin-compression";
import { VitePWA } from "vite-plugin-pwa";

// Les traductions sont écrites une ligne par phrase, avec les quatre langues ensemble
// (src/i18n/lots, src/i18n/longs). Ici on les sépare : « textes:lots/man » ne contient
// que le maninka, et chaque personne ne télécharge que sa langue.
const LANGUES = ["en", "ar", "man", "pul"];
const DOSSIER_TEXTES = new URL("./src/i18n/", import.meta.url).pathname;
const textesParLangue: Plugin = {
  name: "textes-par-langue",
  resolveId: (id) => (id.startsWith("textes:") ? `\0${id}` : null),
  async load(id) {
    const [, source, langue] = id.match(/^\0textes:(\w+)\/(\w+)$/) || [];
    const rang = LANGUES.indexOf(langue);
    if (rang < 0) return null;
    const fichiers = source === "lots"
      ? readdirSync(`${DOSSIER_TEXTES}lots`).filter((f) => /^lot.*\.ts$/.test(f)).sort().map((f) => `${DOSSIER_TEXTES}lots/${f}`)
      : [`${DOSSIER_TEXTES}longs/${source}.ts`];
    const textes: Record<string, string> = {};
    for (const f of fichiers) {
      this.addWatchFile(f);
      const { code } = await transformWithEsbuild(readFileSync(f, "utf8"), f, { format: "cjs", sourcemap: false });
      const m = { exports: {} as { default: Record<string, string[]> } };
      new Function("module", "exports", code)(m, m.exports);
      for (const [fr, trad] of Object.entries(m.exports.default)) if (trad[rang]) textes[fr] = trad[rang];
    }
    return `export default JSON.parse(${JSON.stringify(JSON.stringify(textes))});`;
  },
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiBase = env.VITE_API_URL || "http://localhost:5002";

  // Remplace toutes les occurrences hardcodées de localhost:5002 par l'URL réelle en prod
  const replaceLocalhostPlugin: Plugin = {
    name: "replace-localhost-api",
    transform(code, id) {
      if (
        mode === "production" &&
        id.includes("/src/") &&
        (id.endsWith(".ts") || id.endsWith(".tsx"))
      ) {
        return code.replace(/http:\/\/localhost:5002/g, apiBase);
      }
      return null;
    },
  };

  return {
    plugins: [
      react(),
      textesParLangue,
      replaceLocalhostPlugin,
      viteCompression({ algorithm: "gzip", ext: ".gz" }),
      viteCompression({ algorithm: "brotliCompress", ext: ".br" }),
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.ts",
        registerType: "autoUpdate",
        // Seuls les assets réellement utiles pour l'app shell PWA
        includeAssets: ["logo-moftal.svg"],
        manifest: {
          id: "/",
          name: "Moftal",
          short_name: "Moftal",
          description:
            "La plateforme Moftal — famille, santé, éducation et solidarité.",
          theme_color: "#065f46",
          background_color: "#ffffff",
          display: "standalone",
          orientation: "any",
          scope: "/",
          start_url: "/",
          lang: "fr",
          related_applications: [
            { platform: "webapp", url: "https://moftal.com/manifest.webmanifest" },
          ],
          icons: [
            {
              src: "/icon-moftal-192.png?v=2",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/icon-moftal-512.png?v=2",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/logo-moftal.svg",
              sizes: "any",
              type: "image/svg+xml",
              purpose: "any",
            },
          ],
          categories: ["social", "health", "education", "business"],
          shortcuts: [
            {
              name: "Accueil",
              url: "/",
              icons: [{ src: "/logo-moftal.svg", sizes: "any", type: "image/svg+xml" }],
            },
            {
              name: "Mon Profil",
              url: "/moi/profil",
              icons: [{ src: "/logo-moftal.svg", sizes: "any", type: "image/svg+xml" }],
            },
            {
              name: "Espace Gestion",
              short_name: "Gestion",
              description: "Accès direct à vos espaces de gestion professionnelle",
              url: "/gestion-interne",
              icons: [{ src: "/logo-moftal.svg", sizes: "any", type: "image/svg+xml" }],
            },
          ],
        },
        injectManifest: {
          // PNG exclus du précache : logo.png (227KB) + armoiries (325KB) = 552KB économisés
          globPatterns: ["**/*.{js,css,html,ico,webp,woff2}", "icones/*.svg"],
          // Téléchargés seulement par ceux qui les ouvrent (puis gardés, voir sw.ts) :
          // carte (≈1 Mo), icônes du choix de logo, pages d'administration, autres langues
          globIgnores: ["**/carte-*", "**/maplibre-gl-worker-*", "**/iconLibrary-*", "**/Admin*", "**/langue-*"],
        },
        devOptions: { enabled: false },
      }),
    ],
    base: "/",
    // Styles : voir postcss.config.js (Tailwind + compatibilité anciens navigateurs)
    server: {
      host: '0.0.0.0',
      port: 3000,
      open: false,
      proxy: {
        "/api": { target: "http://localhost:5002", changeOrigin: true },
        "/uploads": { target: "http://localhost:5002", changeOrigin: true },
      },
      hmr: { overlay: true },
      watch: { usePolling: true },
    },
    build: {
      outDir: "dist",
      sourcemap: false,
      minify: "esbuild",
      target: ["es2019", "chrome70", "safari12"],
      chunkSizeWarningLimit: 500,
      // Inline les assets < 4KB en base64 (réduit les requêtes HTTP)
      assetsInlineLimit: 4096,
      // es2020+ supporte nativement modulepreload — pas besoin du polyfill
      modulePreload: { polyfill: false },
      // Accélère le build : ne calcule pas la taille compressée
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          // Fonction granulaire : chaque bibliothèque dans son propre chunk
          // → bundle initial plus petit → moins de JS à parser → TBT réduit
          manualChunks(id) {
            // Traductions : un fichier par langue, chargé seulement si elle est choisie
            const textes = id.match(/textes:(\w+)\/(\w+)/);
            if (textes) return textes[1] === "lots" ? `langue-${textes[2]}` : `langue-${textes[1]}-${textes[2]}`;
            const langue = id.match(/\/src\/i18n\/(?:langs\/|tr-)(en|ar|man|pul)\.ts/)?.[1] || (id.includes("/src/i18n/ar-ecole/") ? "ar" : null);
            if (langue) return `langue-${langue}`;
            if (!id.includes("node_modules")) return undefined;
            // socket.io est lourd et uniquement utilisé dans Arbre.tsx (lazy)
            if (id.includes("/socket.io") || id.includes("/engine.io")) return "socketio";
            // Bibliothèque de carte (lourde) : chargée seulement quand une carte s'ouvre
            if (id.includes("/maplibre-gl/") || id.includes("/@maplibre/")) return "carte";
            // Base commune à toutes les pages. Le reste (PDF, capture, lecteur QR, texte
            // mis en forme…) suit la page qui s'en sert : il ne ralentit plus l'accueil.
            if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser|react-hot-toast|goober|lucide-react)\//.test(id)) return "vendor";
            return undefined;
          },
        },
      },
    },
  };
});
