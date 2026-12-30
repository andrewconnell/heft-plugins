import type { IVariable } from './envSchema.js';

const HEADER: string[] = [
  '# Copy this file to .env, and fill in the values there.',
  '# Commit this file, and never put a real value in it.'
];

/** One line of text, so that nothing in a schema can become a variable. */
function comment(text: string): string {
  return `# ${text.replace(/\s+/g, ' ').trim()}`;
}

function describe({ name, required, schema }: IVariable): string[] {
  const { description, type, enum: allowed } = schema;
  const facts = [
    required ? 'Required' : 'Optional',
    ...(Array.isArray(allowed) ? [`one of: ${allowed.join(', ')}`] : type ? [[type].flat().join(' or ')] : [])
  ];
  return ['', ...(typeof description === 'string' ? [comment(description)] : []), comment(facts.join(', ')), `${name}=`];
}

/** The variables that `text` does not list. One in a comment counts as listed. */
function unlisted(text: string, variables: IVariable[]): IVariable[] {
  const listed = new Set([...text.matchAll(/^[\s#]*(?:export\s+)?([^\s=#]+)\s*=/gm)].map(([, name]) => name));
  return variables.filter(({ name }) => !listed.has(name));
}

/**
 * Returns the new text of `.env.example`, and the names that it adds. Gets
 * the schema's variables only, so that it cannot write a value. The lines of
 * an existing file stay as they are.
 */
export function addToExample(existing: string | undefined, variables: IVariable[]): { text: string; added: string[] } {
  const added = unlisted(existing ?? '', variables);
  const names = added.map(({ name }) => name);
  if (existing !== undefined && added.length === 0) return { text: existing, added: names };
  const lines = added.flatMap(describe);
  if (!existing) return { text: `${[...HEADER, ...lines].join('\n')}\n`, added: names };
  const end = existing.includes('\r\n') ? '\r\n' : '\n';
  return { text: `${existing.replace(/(\r?\n)*$/, '')}${end}${lines.join(end)}${end}`, added: names };
}
