import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// KitStage draws the lab stage itself. Inside a framed KitFrame there would be two stages, one in
// the other, and the scene shrinks to a strip.
describe('labs that lay out their own stage', () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith('-lab.tsx'));
  it.each(files)('%s has one stage', (file) => {
    const src = readFileSync(join(__dirname, file), 'utf8');
    if (src.includes('<KitStage')) expect(src).toContain('framed={false}');
  });
});
