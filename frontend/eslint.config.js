import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Un composant défini dans un autre est recréé à chaque lettre tapée : le champ perd le clavier
      'react-hooks/static-components': 'error',
      // Un nom qui commence par « _ » est volontairement ignoré
      // (ex. retirer le mot de passe d'un objet : const { password: _pw, ...reste } = …)
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        ignoreRestSiblings: true,
      }],
      // Un chargement qui échoue peut laisser la liste vide sans message ;
      // une action de l'utilisateur, elle, doit toujours afficher l'erreur.
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
])
