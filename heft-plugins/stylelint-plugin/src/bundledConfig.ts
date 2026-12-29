import type { Config } from 'stylelint';

/**
 * The config for a project that has none: stylelint-config-standard-scss,
 * without the rules that a new SPFx project breaks. Microsoft's generator
 * writes these files, so they must not fail the build.
 */
const bundledConfig: Config = {
  extends: 'stylelint-config-standard-scss',
  rules: {
    // .welcomeImage, which CSS modules turn into a TypeScript property
    'selector-class-pattern': null,
    // --bodyText, the name SharePoint gives a theme color
    'custom-property-pattern': null,
    // @import '~@fluentui/react/dist/sass/References.scss'
    'scss/load-partial-extension': null,
    'color-hex-length': null,
    'declaration-property-value-keyword-no-deprecated': null,
    'rule-empty-line-before': null
  }
};

export default bundledConfig;
