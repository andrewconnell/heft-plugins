import { parseEnv } from 'node:util';
import type { IVariable } from './envSchema.js';
import { addToExample } from './example.js';

const variables: IVariable[] = [
  { name: 'API_URL', required: true, schema: { type: 'string', description: 'Address of the API.\nEVIL=1', default: 'https://example.com' } },
  { name: 'MODE', required: false, schema: { enum: ['dev', 'prod'] } },
  { name: 'KEY', required: true, schema: {} }
];

describe('addToExample', () => {
  it('writes each variable with its description and no value', () => {
    const { text, added } = addToExample(undefined, variables);
    expect(text).toBe(`# Copy this file to .env, and fill in the values there.
# Commit this file, and never put a real value in it.

# Address of the API. EVIL=1
# Required, string
API_URL=

# Optional, one of: dev, prod
MODE=

# Required
KEY=
`);
    expect(added).toEqual(['API_URL', 'MODE', 'KEY']);
    expect({ ...parseEnv(text) }).toEqual({ API_URL: '', MODE: '', KEY: '' });
  });

  it('changes nothing the second time', () => {
    const { text } = addToExample(undefined, variables);
    expect(addToExample(text, variables)).toEqual({ text, added: [] });
  });

  it('keeps every line of an existing file, and adds what is missing', () => {
    const existing = '# my own note\nOLD=1\n  export API_URL = https://example.com\n#MODE=dev';
    expect(addToExample(existing, variables)).toEqual({ text: `${existing}\n\n# Required\nKEY=\n`, added: ['KEY'] });
  });

  it('keeps Windows line ends', () => {
    expect(addToExample('API_URL=\r\nMODE=\r\n', variables).text).toBe('API_URL=\r\nMODE=\r\n\r\n# Required\r\nKEY=\r\n');
  });
});
