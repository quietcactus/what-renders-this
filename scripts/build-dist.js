/**
 * Build the installable plugin into dist/.
 *
 * Stages the plugin file, readme.txt, README.md, LICENSE, includes/ and
 * assets/ into dist/what-renders-this/, then zips that folder to
 * dist/what-renders-this.zip with what-renders-this/ as the zip root. A flat
 * zip unpacks loose into wp-content/plugins/ and WordPress will not recognise
 * it as a plugin, so the zip is read back and checked before the build passes.
 *
 * No dependencies: the zip step shells out to PowerShell on Windows and to
 * `zip` everywhere else.
 *
 * Run:   npm run build
 * Then:  gh release create "v$(npm run -s build -- --version)" dist/what-renders-this.zip
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SLUG = 'what-renders-this';
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, SLUG);
const ZIP = path.join(DIST, SLUG + '.zip');
const IS_WINDOWS = process.platform === 'win32';

// What ships, relative to the repo root.
const SOURCES = [SLUG + '.php', 'readme.txt', 'README.md', 'LICENSE', 'includes', 'assets'];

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
 * The header, the runtime constant and readme.txt's Stable tag all state the
 * version independently. Shipping them out of sync means the .org listing
 * advertises a version the zip does not contain, and the asset cache-buster
 * does not change.
 */
function checkVersions(version) {
  const constant = read(SLUG + '.php').match(/define\('WRT_INSPECTOR_VERSION',\s*'([^']+)'\)/);
  const stable = read('readme.txt').match(/^Stable tag:\s*(.+?)\s*$/m);
  const pairs = [
    ['WRT_INSPECTOR_VERSION', constant ? constant[1] : '(missing)'],
    ['readme.txt Stable tag', stable ? stable[1] : '(missing)'],
  ];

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
function walk(dir, base) {
  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full)];
  });
}

function sourceFiles() {
  return SOURCES.flatMap((source) => {
    const full = path.join(ROOT, source);

    if (!fs.existsSync(full)) {
      fail('missing ' + source);
    }

    return fs.statSync(full).isDirectory() ? walk(full, ROOT) : [source];
  });
}

/**
 * Rebuild the staging folder from scratch, reporting anything the previous
 * build had that this one drops, so nothing disappears from dist silently.
 */
function stage(files) {
  const shipped = new Set(files.map(toPosix));
  const dropped = walk(STAGE, STAGE).map(toPosix).filter((file) => !shipped.has(file));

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

  const result = IS_WINDOWS
    ? powershell('Compress-Archive -LiteralPath ' + psQuote(STAGE) + ' -DestinationPath ' + psQuote(ZIP))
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
  // what-renders-this\includes\x.php unpacks as one flat file on Linux hosts.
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
