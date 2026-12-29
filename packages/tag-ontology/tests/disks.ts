// Folders on the disks to test: the internal one, and those that TEST_DISKS names (USB, network), separated by ;
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

export const DISKS = [tmpdir(), ...(process.env.TEST_DISKS ?? '').split(';').filter(Boolean)];

export function folder(context: TestContext, disk = tmpdir()): string {
  const root = mkdtempSync(join(disk, 'tag ontology '));
  context.after(() => {
    // macOS can still list a file with a Korean name on a USB disk after it was deleted. Such a disk is thrown away whole.
    try { rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch (error) { if (disk === tmpdir()) throw error; }
  });
  return root;
}
