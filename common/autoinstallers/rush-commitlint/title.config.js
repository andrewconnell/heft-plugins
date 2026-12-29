import config from './commitlint.config.js';

// Pull request titles. commitlint skips merge, revert and fixup messages
// by default. The commit hook needs that, but a title must follow the rules.
export default { ...config, defaultIgnores: false };
