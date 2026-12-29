// Runs the tests that touch files on more kinds of disks than the internal one: USB (exFAT, FAT32), a network share on
// Windows, and a disk that tells a.md from A.md on macOS. They are made for the run and removed after it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const at = mkdtempSync(join(tmpdir(), 'disks-')), disks = [], undo = [];
const run = (command, ...args) => {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8' });
  if (error || status !== 0) throw new Error(`${command} ${args.join(' ')}: ${error?.message ?? (stderr || stdout).trim()}`);
  return stdout;
};

const make = {
  darwin() {
    for (const [i, format] of ['ExFAT', 'MS-DOS FAT32', 'Case-sensitive APFS'].entries()) {
      const image = join(at, `${i}.dmg`), mount = join(at, `disk ${i}`);
      run('hdiutil', 'create', '-quiet', '-size', '40m', '-fs', format, '-volname', `TEST${i}`, image);
      run('hdiutil', 'attach', '-quiet', '-nobrowse', '-mountpoint', mount, image);
      undo.push(() => run('hdiutil', 'detach', '-quiet', '-force', mount));
      disks.push(mount);
    }
  },
  linux() {
    const image = join(at, 'usb.img'), mount = join(at, 'usb disk');
    mkdirSync(mount);
    run('truncate', '-s', '60M', image);
    run('mkfs.exfat', image);
    run('sudo', 'mount', '-o', `loop,uid=${process.getuid()}`, image, mount);
    undo.push(() => run('sudo', 'umount', mount));
    disks.push(mount);
  },
  win32() {
    const image = join(at, 'usb.vhd'), script = join(at, 'diskpart.txt'), share = join(at, 'share');
    const diskpart = (...lines) => { writeFileSync(script, lines.join('\r\n')); run('diskpart', '/s', script); };
    diskpart(`create vdisk file="${image}" maximum=300`, `select vdisk file="${image}"`, 'attach vdisk', 'create partition primary', 'format fs=exfat quick label=TEST', 'assign letter=X');
    undo.push(() => diskpart(`select vdisk file="${image}"`, 'detach vdisk'));
    mkdirSync(share);
    run('net', 'share', `tagtest=${share}`, '/grant:Everyone,FULL');
    undo.push(() => run('net', 'share', 'tagtest', '/delete', '/y'));
    run('net', 'use', 'Y:', '\\\\localhost\\tagtest');
    undo.push(() => run('net', 'use', 'Y:', '/delete', '/y'));
    disks.push('X:\\', 'Y:\\', '\\\\localhost\\tagtest');
  },
}[process.platform];

let status = 1;
try {
  make();
  const home = new URL('../packages/tag-ontology/', import.meta.url), tests = ['place', 'write', 'settings', 'scan', 'overlay'].map(name => `tests/${name}.test.ts`);
  ({ status } = spawnSync(process.execPath, ['--conditions=source', '--test', ...tests], { cwd: home, stdio: 'inherit', env: { ...process.env, TEST_DISKS: disks.join(';') } }));
} finally {
  for (const step of undo.reverse()) try { step(); } catch (error) { console.error(error.message); }
  // Nothing of a disk that is still there is deleted: its folder is then not empty.
  try {
    for (const entry of readdirSync(at, { withFileTypes: true })) if (entry.isFile() || entry.name === 'share') rmSync(join(at, entry.name), { recursive: true, force: true, maxRetries: 10 }); else rmdirSync(join(at, entry.name));
    rmdirSync(at);
  } catch (error) { console.error(`left ${at}: ${error.message}`); }
}
process.exitCode = status ?? 1;
