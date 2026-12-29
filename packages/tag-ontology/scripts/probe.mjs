// probe.mjs <folder>...: how file numbers, names, links, read-only and rename behave there.
import fs from 'node:fs'; import { join } from 'node:path';
for (const base of process.argv.slice(2)) {
  const at = fs.mkdtempSync(join(base, 'probe-')), out = {}; const t = (n, f) => { try { out[n] = f(); } catch (e) { out[n] = `${e.code}: ${e.message.slice(0, 70)}`; } };
  const id = p => { const s = fs.statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; };
  const a = join(at, 'a'), b = join(at, 'b'); fs.mkdirSync(a); fs.mkdirSync(b);
  t('ids differ', () => id(a) !== id(b)); t('id stable', () => id(a) === id(a)); t('id', () => id(a));
  t('empty files differ', () => { fs.writeFileSync(join(at, 'e1'), ''); fs.writeFileSync(join(at, 'e2'), ''); return `${id(join(at, 'e1')) !== id(join(at, 'e2'))} ${id(join(at, 'e1'))} ${id(join(at, 'e2'))}`; });
  t('case-insensitive', () => fs.existsSync(join(at, 'A'))); t('same id by other case', () => fs.existsSync(join(at, 'A')) && id(join(at, 'A')) === id(a));
  t('realpath', () => fs.realpathSync(at) === at); t('native', () => fs.realpathSync.native(at));
  t('symlink file', () => { fs.writeFileSync(join(at, 'x'), 'x'); fs.symlinkSync(join(at, 'x'), join(at, 'l')); return fs.lstatSync(join(at, 'l')).isSymbolicLink(); });
  t('junction', () => { fs.symlinkSync(a, join(at, 'j'), 'junction'); return fs.lstatSync(join(at, 'j')).isSymbolicLink(); });
  t('rename over', () => { fs.writeFileSync(join(at, 'n'), 'new'); fs.renameSync(join(at, 'n'), join(at, 'x')); return fs.readFileSync(join(at, 'x'), 'utf8'); });
  t('id after rename over', () => id(join(at, 'x'))); t('wx', () => { try { fs.writeFileSync(join(at, 'x'), 'y', { flag: 'wx' }); return 'overwrote'; } catch (e) { return e.code; } });
  t('read-only', () => { fs.chmodSync(join(at, 'x'), 0o444); try { fs.accessSync(join(at, 'x'), fs.constants.W_OK); return 'still writable'; } catch (e) { return e.code; } finally { fs.chmodSync(join(at, 'x'), 0o644); } });
  t('in place r+', () => { const h = fs.openSync(join(at, 'x'), 'r+'); fs.writeSync(h, 'zz', 0); fs.ftruncateSync(h, 2); fs.closeSync(h); return fs.readFileSync(join(at, 'x'), 'utf8'); });
  t('korean name', () => { const n = '한글 é.md'; fs.writeFileSync(join(at, n), ''); return fs.readdirSync(at).includes(n) ? 'as written' : fs.readdirSync(at).some(x => x.normalize() === n.normalize()) ? 'other normalization' : 'lost'; });
  console.log(`== ${base}`, out); try { fs.rmSync(at, { recursive: true, force: true, maxRetries: 3 }); } catch {}
}
