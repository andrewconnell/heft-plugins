import { findImports } from './sass.js';

describe('findImports', () => {
  it.each([
    [`@import 'a';`, [1]],
    [`@import '~@fluentui/react/dist/sass/References.scss';`, [1]],
    [`\n@import "a", "b";\n.x { @import 'c'; }`, [2, 3]],
    [`@import url(https://example.com/a.css);\n@import 'a';`, [2]],
    [`@import 'https://example.com/a.css';\n@import '//example.com/a';\n@import 'a.css';`, []],
    [`@import 'theme.css', 'b';`, [1]],
    [`@import 'print' print;\n@import url('a');`, []],
    [`// @import 'a';\n/* @import 'b';\n@import 'c'; */\n@use 'd';`, []],
    [`.x { content: "// @import 'a';"; }\n@import 'b';`, [2]],
    [`@import'a';\n@import"b";`, [1, 2]],
    [`@import url(//example.com/a); @import 'a';`, [1]],
    [`.x { background: url(data:image/png;base64,//8A); } @import 'a';`, [1]],
    [`@import-like 'a';`, []],
    [`/* it's */ @import 'a'; // it's\n@import 'b';`, [1, 2]]
  ])('%s', (scss, lines) => {
    expect(findImports(scss)).toEqual(lines);
  });
});
