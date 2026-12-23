/**
 * Build the installable plugin into dist/.
 *
 * Generic across plugins: everything project-specific comes from package.json.
 *   name   the plugin slug. The main file is <name>.php and the zip root is <name>/.
 *   files  what ships, relative to the repo root. Files or directories.
 *
 * Inside shipped directories, every `tests/` and `node_modules/` directory and
 * every dotfile (.gitkeep, .DS_Store) is left out.
 *
 * Stages the shipped files into dist/<name>/, then zips that folder to
 * dist/<name>.zip with <name>/ as the zip root. A flat zip unpacks loose into
 * wp-content/plugins/ and WordPress will not recognise it as a plugin, so the
 * zip is read back and checked before the build passes.
 *
 * No dependencies: the zip step uses Windows' built-in tar.exe on Windows and
 * `zip` everywhere else.
 *
 * Run:   npm run build
 * Then:  npm run release, which builds again and publishes the zip
 *
 * Keep this file identical in every plugin: fix it in wp-plugin-starter and
 * copy it over, rather than editing a copy.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const IS_WINDOWS = process.platform === 'win32';
const EXCLUDED_DIRS = new Set(['tests', 'node_modules']);

function fail(message) {
  console.error('build failed: ' + message);
  process.exit(1);
}

function toPosix(file) {
  return file.split(path.sep).join('/');
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function config() {
  let pkg;

  try {
    pkg = JSON.parse(read('package.json'));
  } catch (e) {
    fail('could not read package.json: ' + e.message);
  }

  if (!pkg.name || !/^[a-z0-9-]+$/.test(pkg.name)) {
    fail('package.json "name" must be the plugin slug (lowercase letters, digits, dashes).');
  }

  if (!Array.isArray(pkg.files) || !pkg.files.length) {
    fail('package.json "files" must list what ships in the zip.');
  }

  if (!pkg.files.includes(pkg.name + '.php')) {
    fail('package.json "files" must include the main plugin file, ' + pkg.name + '.php.');
  }

  return { slug: pkg.name, sources: pkg.files };
}

const { slug: SLUG, sources: SOURCES } = config();
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, SLUG);
const ZIP = path.join(DIST, SLUG + '.zip');

function git(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });

  return result.status === 0 ? result.stdout.trim() : null;
}

function pluginVersion() {
  const match = read(SLUG + '.php').match(/^[\s*]*Version:\s*(.+?)\s*$/m);

  if (!match) {
    fail('could not read Version from the ' + SLUG + '.php header');
  }

  return match[1];
}

/**
 * The header, a *_VERSION constant and readme.txt's Stable tag can all state
 * the version independently. Shipping them out of sync means the .org listing
 * advertises a version the zip does not contain, and asset cache-busting keyed
 * on the constant does not change. Each check runs only when that source
 * exists.
 */
function checkVersions(version) {
  const pairs = [];
  const constant = read(SLUG + '.php').match(/define\(\s*['"]([A-Z0-9_]+_VERSION)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);

  if (constant) {
    pairs.push([constant[1], constant[2]]);
  }

  if (SOURCES.includes('readme.txt')) {
    const stable = read('readme.txt').match(/^Stable tag:\s*(.+?)\s*$/m);

    pairs.push(['readme.txt Stable tag', stable ? stable[1] : '(missing)']);
  }

  pairs.forEach(([label, value]) => {
    if (value !== version) {
      fail(label + ' is "' + value + '" but the plugin header says "' + version + '"');
    }
  });
}

/**
 * dist/ is gitignored, so switching branches never touches it and a build
 * holds whatever tree it was made from. Building from anything but a clean
 * main with every branch merged ships a half-state, so say so loudly. It is a
 * warning rather than a refusal, because a local test build from a topic
 * branch is sometimes exactly the point.
 */
function warnAboutSource() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);

  if (branch === null) {
    console.warn('warning: not a git checkout, building from the files as they are.');
    return;
  }

  if (branch !== 'main') {
    console.warn('warning: building from "' + branch + '", not main.');
  }

  if (git(['status', '--porcelain', '--', ...SOURCES])) {
    console.warn('warning: uncommitted changes in ' + SOURCES.join(', ') + ' are included.');
  }

  const unmerged = git(['branch', '--no-merged', 'HEAD', '--format=%(refname:short)']);

  if (unmerged) {
    console.warn('warning: these branches are not merged into this build:');
    unmerged.split(/\r?\n/).forEach((name) => console.warn('  ' + name));
  }
}

/**
 * Every file under a directory, relative to `base`.
 */
function walk(dir, base, skipExcluded) {
  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    if (skipExcluded && entry.name.startsWith('.')) {
      return [];
    }

    if (entry.isDirectory()) {
      return skipExcluded && EXCLUDED_DIRS.has(entry.name) ? [] : walk(full, base, skipExcluded);
    }

    return [path.relative(base, full)];
  });
}

function sourceFiles() {
  return SOURCES.flatMap((source) => {
    const full = path.join(ROOT, source);

    if (!fs.existsSync(full)) {
      fail('missing ' + source + ' (listed in package.json "files")');
    }

    return fs.statSync(full).isDirectory() ? walk(full, ROOT, true) : [source];
  });
}

/**
 * Rebuild the staging folder from scratch, reporting anything the previous
 * build had that this one drops, so nothing disappears from dist silently.
 */
function stage(files) {
  const shipped = new Set(files.map(toPosix));
  const dropped = walk(STAGE, STAGE, false).map(toPosix).filter((file) => !shipped.has(file));

  if (dropped.length) {
    console.log('Removing ' + dropped.length + ' file(s) no longer in the source:');
    dropped.forEach((file) => console.log('  ' + file));
  }

  fs.rmSync(STAGE, { recursive: true, force: true });

  files.forEach((file) => {
    const target = path.join(STAGE, file);

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), target);
  });
}

function powershell(command) {
  return spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', "$ProgressPreference = 'SilentlyContinue'; " + command],
    { encoding: 'utf8' }
  );
}

function psQuote(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

function zip() {
  fs.rmSync(ZIP, { force: true });

  // Not Compress-Archive: launched from pwsh 7 it loads Archive 1.0.1.0, which writes
  // backslash paths that PHP on Linux extracts as flat files. Full path, since Git Bash's GNU tar can't zip.
  const result = IS_WINDOWS
    ? spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', ZIP, SLUG], { cwd: DIST, encoding: 'utf8' })
    : spawnSync('zip', ['-rq', ZIP, SLUG], { cwd: DIST, encoding: 'utf8' });

  if (result.error || result.status !== 0) {
    fail('could not create the zip.\n' + (result.error ? result.error.message : result.stderr));
  }
}

function zipEntries() {
  const result = IS_WINDOWS
    ? powershell(
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
      '$zip = [IO.Compression.ZipFile]::OpenRead(' + psQuote(ZIP) + '); ' +
      '$zip.Entries | ForEach-Object { $_.FullName }; $zip.Dispose()'
    )
    : spawnSync('unzip', ['-Z1', ZIP], { encoding: 'utf8' });

  if (result.error || result.status !== 0) {
    fail('could not read the zip back.\n' + (result.error ? result.error.message : result.stderr));
  }

  // Backslashes are left as-is on purpose: an entry stored as
  // my-plugin\includes\x.php unpacks as one flat file on Linux hosts.
  return result.stdout
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter((name) => name !== '' && !name.endsWith('/'));
}

/**
 * Read the zip back and compare it to what was staged, since a zip that
 * quietly skipped a file installs fine and fails later.
 */
function verify(files) {
  const expected = files.map((file) => SLUG + '/' + toPosix(file));
  const actual = new Set(zipEntries());
  const missing = expected.filter((name) => !actual.has(name));
  const extra = [...actual].filter((name) => !expected.includes(name));

  if (missing.length || extra.length) {
    fail(
      'the zip does not match the staged files.' +
      (missing.length ? '\n  missing: ' + missing.slice(0, 10).join(', ') : '') +
      (extra.length ? '\n  unexpected: ' + extra.slice(0, 10).join(', ') : '')
    );
  }
}

const version = pluginVersion();

if (process.argv.includes('--version')) {
  console.log(version);
  process.exit(0);
}

checkVersions(version);
warnAboutSource();

const files = sourceFiles();

stage(files);
zip();
verify(files);

const kilobytes = (fs.statSync(ZIP).size / 1024).toFixed(1);

console.log('Built dist/' + SLUG + '.zip: version ' + version + ', ' + files.length + ' files, ' + kilobytes + ' KB.');
