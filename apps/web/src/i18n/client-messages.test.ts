import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import all from '@knj/i18n/messages/ru.json';
import { labModel } from '@knj/physics';
import { describe, expect, it } from 'vitest';
import { KIT_LABS } from '@/features/labs/kit/registry';
import { coreMessages, labMessages, SERVER_ONLY } from './client-messages';

const src = join(import.meta.dirname, '..');
const files = (readdirSync(src, { recursive: true }) as string[])
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
  .map((f) => ({ path: f.replaceAll('\\', '/'), text: readFileSync(join(src, f), 'utf8') }));
const isClient = (text: string) =>
  /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*['"]use client['"]/.test(text);
const namespaces = (text: string) =>
  [...text.matchAll(/useTranslations\('([^']+)'\)/g)].map((m) => m[1]!);
const has = (messages: object, path: string) =>
  path
    .split('.')
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages) !==
  undefined;
const size = (x: object) => JSON.stringify(x).length;

const byPath = new Map(files.map((f) => [f.path, f.text]));
/** Source file of a relative or `@/` import; undefined for packages. */
function resolve(from: string, spec: string): string | undefined {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return undefined;
  const base = spec.startsWith('@/') ? spec.slice(2) : posix.join(posix.dirname(from), spec);
  return [`${base}.tsx`, `${base}.ts`, `${base}/index.ts`].find((p) => byPath.has(p));
}
/** The file and everything it imports, static and dynamic. */
function reachable(path: string, seen = new Set<string>()): Set<string> {
  if (seen.has(path)) return seen;
  seen.add(path);
  for (const m of byPath.get(path)!.matchAll(/(?:from|import\()\s*'([^']+)'/g)) {
    const next = resolve(path, m[1]!);
    if (next) reachable(next, seen);
  }
  return seen;
}

describe('messages sent to the browser', () => {
  it('cover every client component outside the labs and the studio', () => {
    const core = coreMessages(all);
    const used = files
      .filter((f) => isClient(f.text) && !/features\/(labs|studio)\//.test(f.path))
      // The studio's legal form lives with billing and is shown under the studio provider.
      .filter((f) => !f.path.endsWith('billing/legal-form.tsx'))
      .flatMap((f) => namespaces(f.text).map((ns) => ({ file: f.path, ns })));
    expect(used.length).toBeGreaterThan(20);
    expect(used.filter((u) => !has(core, u.ns))).toEqual([]);
    expect(used.filter((u) => (SERVER_ONLY as readonly string[]).includes(u.ns))).toEqual([]);
  });

  it('carry the texts of each lab to its own page', () => {
    const entries = (view: string) => {
      const file = byPath.get(view)!;
      const imports = [
        ...file.matchAll(/(\w+|'[\w-]+')( =|:) dynamic\(\(\) => import\('(.+?)'\)/g),
      ];
      return imports.map((m) => ({
        name: m[1]!.replaceAll("'", ''),
        path: resolve(view, m[3]!)!,
      }));
    };
    const kit = entries('features/labs/kit/kit-view.tsx');
    expect(kit.map((e) => e.name).sort()).toEqual(Object.keys(KIT_LABS).sort());
    // Model labs: the code is in the switch next to the component (scenarios share one view).
    const views = 'features/labs/lab-view.tsx';
    const model = entries(views).flatMap(({ name, path }) => {
      const code = new RegExp(`case '([\\w-]+)':\\s*return \\(\\s*<${name}\\b`).exec(
        byPath.get(views)!,
      );
      return code ? [{ name: code[1]!, path }] : [];
    });
    expect(model.length).toBeGreaterThan(10);

    for (const { name: code, path } of [...kit, ...model]) {
      const messages = labMessages(all, code);
      const used = [...reachable(path)].flatMap((f) => namespaces(byPath.get(f)!));
      expect(used.length, code).toBeGreaterThan(0);
      // The bare `labs.kit` namespace means the shared parts.
      const missing = used.filter(
        (ns) => !has(messages, ns === 'labs.kit' ? 'labs.kit.issue' : ns),
      );
      expect(missing, code).toEqual([]);
    }
    for (const key of Object.keys(all.labs.models)) {
      const code = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      expect(labModel(code), code).toBeTruthy();
      expect(has(labMessages(all, code), `labs.models.${key}`), code).toBe(true);
    }
  });

  it('stay small on ordinary pages', () => {
    expect(size(coreMessages(all))).toBeLessThan(size(all) / 5);
  });
});
