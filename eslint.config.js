// Expo's recommended flat config (React, React Hooks, TypeScript, import rules).
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // React Compiler rules new in SDK 56. The app doesn't use the compiler and the
    // flagged code works, so they warn until the backlog item to fix them is done.
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    // Generated or build output; linting it only produces noise.
    ignores: ['dist/*', 'drizzle/*'],
  },
]);
