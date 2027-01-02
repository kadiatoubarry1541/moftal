/// <reference types="vite/client" />

// Traductions d'une seule langue, préparées par vite.config.ts à partir de src/i18n
declare module "textes:*" {
  const textes: Record<string, string>;
  export default textes;
}
