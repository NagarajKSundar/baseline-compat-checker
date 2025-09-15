/* ESLint configuration for Baseline Compatibility Checker */
module.exports = {
  root: true,
  env: {
    es2022: true,
    node: true,
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: undefined, // Not using project-aware rules for speed; can enable if needed
    sourceType: 'module',
    ecmaVersion: 'latest'
  },
  plugins: ['@typescript-eslint'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended'
  ],
  ignorePatterns: ['out/', 'node_modules/'],
  rules: {
    // Core adjustments
    'no-console': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/explicit-module-boundary-types': 'off',
  },
  overrides: [
    {
      files: ['test/**/*.{ts,js}'],
      env: { mocha: true },
      rules: {
        '@typescript-eslint/no-unused-expressions': 'off',
      }
    }
  ]
};
