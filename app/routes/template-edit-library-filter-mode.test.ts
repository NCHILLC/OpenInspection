import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url)); // = <root>/app/routes
const routeSrc = readFileSync(path.join(here, 'template-edit.tsx'), 'utf8');

/**
 * The template editor used to pin the shared comment-library drawer to `auto` with a no-op setter and to
 * reset the hook to `auto` on every open, so the drawer's own Auto/All switch could never work.
 */
describe('template comment library: Auto/All switch', () => {
  it('passes the shared hook filterMode and setter into the shared drawer', () => {
    expect(routeSrc).toContain('filterMode: comments.filterMode');
    expect(routeSrc).toContain('setFilterMode: comments.setFilterMode');
  });

  it('no longer pins the drawer to auto with a no-op setter', () => {
    expect(routeSrc).not.toContain('setFilterMode: () => {}');
    expect(routeSrc).not.toMatch(/filterMode:\s*"auto"/);
  });

  it('keeps the owner choice when the library is reopened', () => {
    expect(routeSrc).not.toContain('comments.setFilterMode("auto")');
  });

  it('still reuses the shared CommentLibraryDrawer rather than a local copy', () => {
    expect(routeSrc).toContain('<CommentLibraryDrawer');
  });
});
