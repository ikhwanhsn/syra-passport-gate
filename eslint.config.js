import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules', 'dist'] },
  ...tseslint.configs.recommended,
  { files: ['**/*.ts'], rules: { 'no-console': ['error', { allow: ['error'] }] } },
  { files: ['scripts/**'], rules: { 'no-console': 'off' } },
);
