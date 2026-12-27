// 시험이 놓치기 쉬운 잘못을 본다. 코드의 모양은 Prettier가 맞춘다.
import js from '@eslint/js'
import globals from 'globals'

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/.venv/**',
      'app/marked/**',
      'app/xterm/**',
      'app/dev/gateway/**',
      'app/samples/**'
    ]
  },
  js.configs.recommended,
  {
    // 뒤의 여섯은 preload가 창에 내놓는 것
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        agent: 'readonly',
        aside: 'readonly',
        float: 'readonly',
        quick: 'readonly',
        athena: 'readonly',
        term: 'readonly'
      }
    },
    rules: {
      'no-empty': 'off',
      'no-control-regex': 'off',
      'no-regex-spaces': 'off',
      'no-cond-assign': 'off',
      'no-useless-escape': 'off',
      'no-useless-assignment': 'off',
      'one-var': ['error', {initialized: 'never'}], // 값을 주는 선언은 하나씩
      'no-unused-vars': [
        'error',
        {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_'}
      ]
    }
  },
  {files: ['app/tests/**'], rules: {'no-unused-vars': 'off', 'no-irregular-whitespace': 'off'}},
  // 띄운 화면 안에 두는 것
  {
    files: ['app/tests/check.mjs'],
    languageOptions: {globals: {lines: 'readonly', gates: 'readonly', drafts: 'readonly', record: 'readonly'}}
  },
  {files: ['app/pdf/read.cjs'], rules: {'one-var': 'off'}}, // 시험이 내용을 지켜 손대지 않는다
  {files: ['**/*.cjs'], languageOptions: {sourceType: 'commonjs'}}
]
