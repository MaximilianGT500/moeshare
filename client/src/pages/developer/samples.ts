import type { ApiOperation, ApiSchema } from '../../lib/types';

export type SampleLanguage = 'curl' | 'javascript' | 'python';
export type ApiMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface SampleInput {
  base: string;
  path: string;
  method: ApiMethod;
  operation: ApiOperation;
  token: string;
  resolve: (schema: ApiSchema) => ApiSchema;
}

const typeOf = (schema: ApiSchema) => (Array.isArray(schema.type) ? schema.type.find((entry) => entry !== 'null') : schema.type);

export function exampleOf(schema: ApiSchema, resolve: (schema: ApiSchema) => ApiSchema, name = ''): unknown {
  const real = resolve(schema);
  if (real.examples && real.examples.length) return real.examples[0];
  if (real.enum && real.enum.length) return real.enum[0];
  const type = typeOf(real);
  if (type === 'integer') return name === 'page' ? 1 : name === 'limit' ? 20 : 42;
  if (type === 'boolean') return true;
  if (type === 'array') return real.items ? [exampleOf(real.items, resolve)] : [];
  if (type === 'object') return bodyExample(real, resolve);
  if (real.format === 'uri') return 'https://example.com/bild.png';
  if (real.format === 'email') return 'emi@example.com';
  return { title: 'Urlaub', content: 'Hallo Mia', tag: 'urlaub', name: 'Lea', description: 'Am See' }[name] || 'text';
}

function bodyExample(schema: ApiSchema, resolve: (schema: ApiSchema) => ApiSchema) {
  const properties = Object.entries(schema.properties || {});
  const required = new Set(schema.required || []);
  const wanted = required.size ? properties.filter(([key]) => required.has(key)) : [];
  const extra = properties.filter(
    ([key, value]) => !required.has(key) && ['title', 'tags', 'expires', 'name', 'user'].includes(key) && !value.$ref
  );
  const chosen = [...wanted, ...extra.slice(0, Math.max(0, 3 - wanted.length))];
  return Object.fromEntries((chosen.length ? chosen : properties.slice(0, 2)).map(([key, value]) => [key, exampleOf(value, resolve, key)]));
}

function parts({ path, operation, resolve }: SampleInput) {
  const filled = path.replace('{id}', path.startsWith('/api/uploads') ? 'UPLOAD_ID' : '42').replace('{name}', 'bild.png');
  const content = operation.requestBody?.content || {};
  const kind = Object.keys(content)[0] || '';
  const body = kind === 'application/json' ? bodyExample(resolve(content[kind].schema), resolve) : null;
  return { filled, kind, body };
}

const quote = (value: string) => value.replace(/'/g, "'\\''");

export function sampleFor(language: SampleLanguage, input: SampleInput): string {
  const { base, method, token } = input;
  const { filled, kind, body } = parts(input);
  const url = `${base}${filled}`;
  const upper = method.toUpperCase();
  const offset = kind === 'application/offset+octet-stream';
  if (language === 'curl') {
    const lines = ['curl'];
    if (kind === 'application/octet-stream') lines.push('-T bild.png');
    else if (upper !== 'GET' && !(upper === 'POST' && (body || kind === 'multipart/form-data'))) lines.push(`-X ${upper}`);
    lines.push(`-H "Authorization: Bearer ${token}"`);
    if (kind === 'multipart/form-data') lines.push('-F "file=@bild.png"');
    if (offset) lines.push(`-H "Content-Type: ${kind}"`, '-H "Upload-Offset: 0"', '--data-binary @teil-1');
    if (body) lines.push('-H "Content-Type: application/json"', `-d '${quote(JSON.stringify(body))}'`);
    lines.push(url);
    return lines.join(' \\\n  ').replace('curl \\\n  ', 'curl ');
  }
  if (language === 'javascript') {
    const rows: string[] = [];
    if (kind === 'multipart/form-data') rows.push('const form = new FormData();', "form.append('file', file);", '');
    const options = [
      `  headers: { Authorization: 'Bearer ${token}'${body ? ", 'Content-Type': 'application/json'" : offset ? `, 'Content-Type': '${kind}', 'Upload-Offset': '0'` : ''} },`,
    ];
    if (upper !== 'GET') options.unshift(`  method: '${upper}',`);
    if (body) options.push(`  body: JSON.stringify(${JSON.stringify(body, null, 2).split('\n').join('\n  ')}),`);
    else if (kind === 'multipart/form-data') options.push('  body: form,');
    else if (kind) options.push('  body: file,');
    rows.push(`const response = await fetch('${url}', {`, ...options, '});', 'const data = await response.json();');
    return rows.join('\n');
  }
  const args = [`    headers={"Authorization": "Bearer ${token}"${offset ? `, "Content-Type": "${kind}", "Upload-Offset": "0"` : ''}},`];
  if (body) {
    const python = JSON.stringify(body, null, 4)
      .replace(/\btrue\b/g, 'True')
      .replace(/\bfalse\b/g, 'False')
      .replace(/\bnull\b/g, 'None');
    args.push(`    json=${python.split('\n').join('\n    ')},`);
  } else if (kind === 'multipart/form-data') args.push('    files={"file": open("bild.png", "rb")},');
  else if (kind) args.push('    data=open("bild.png", "rb"),');
  return ['import requests', '', `response = requests.${method}(`, `    "${url}",`, ...args, ')', 'print(response.json())'].join('\n');
}
