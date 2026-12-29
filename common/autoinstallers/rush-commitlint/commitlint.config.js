export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // .claude/rules/COMMITS.md
    'header-max-length': [2, 'always', 50]
  }
};
