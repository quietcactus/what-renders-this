/**
 * Publish the current version so installed sites can update to it.
 *
 * Builds dist/<name>.zip, then creates the GitHub release vX.Y.Z with the zip
 * attached, in the repo the plugin's Update URI header points at. Runs locally
 * with the gh CLI, so releases don't depend on GitHub Actions.
 *
 * Run: npm run release (add -- --dry-run to build and check without publishing)
 *
 * Keep this file identical in every plugin: fix it in wp-plugin-starter and
 * copy it over, rather than editing a copy.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(__dirname, 'build-dist.js');
const DRY_RUN = process.argv.includes('--dry-run');

function fail(message) {
  console.error('release failed: ' + message);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });

  if (result.error || result.status !== 0) {
    fail(command + ' ' + args.slice(0, 3).join(' ') + '\n' + (result.error ? result.error.message : result.stderr));
  }

  return result.stdout.trim();
}

// Sites get whatever is built here, so only a clean, pushed main can ship.
function checkSource() {
  run('git', ['fetch', '--quiet', 'origin', 'main']);

  if (run('git', ['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') {
    fail('switch to main first.');
  }

  if (run('git', ['status', '--porcelain'])) {
    fail('there are uncommitted changes.');
  }

  if (run('git', ['rev-parse', 'HEAD']) !== run('git', ['rev-parse', 'origin/main'])) {
    fail('main does not match origin/main. Pull or push first.');
  }
}

/**
 * owner/name from the Update URI header, the address installed sites check.
 * The updater ignores the plugin when its constant differs from the header.
 */
function updateRepo(slug) {
  const plugin = fs.readFileSync(path.join(ROOT, slug + '.php'), 'utf8');
  const header = plugin.match(/^[\s*]*Update URI:\s*(https:\/\/github\.com\/([\w.-]+\/[\w.-]+))\s*$/m);
  const constant = plugin.match(/define\(\s*['"][A-Z0-9_]+_UPDATE_URI['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);

  if (!header) {
    fail('the Update URI header must be https://github.com/<owner>/<repo>.');
  }

  if (!constant || constant[1] !== header[1]) {
    fail('the *_UPDATE_URI constant must equal the Update URI header, ' + header[1] + '.');
  }

  return header[2];
}

function checkRepo(repo, tag) {
  if (run('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility']) !== 'PUBLIC') {
    fail(repo + ' is not public, so sites could not download the update.');
  }

  const result = spawnSync('gh', ['release', 'view', tag, '--repo', repo], { encoding: 'utf8' });

  if (result.status === 0) {
    fail(tag + ' is already released. Bump the version first.');
  }

  if (result.error || !/release not found/i.test(result.stderr)) {
    fail('could not check ' + repo + '\n' + (result.error ? result.error.message : result.stderr));
  }
}

if (!DRY_RUN) {
  checkSource();
}

const slug = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).name;
const tag = 'v' + run(process.execPath, [BUILD, '--version']);

// The updater only accepts X.Y.Z tags, so any other version would never be offered.
if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
  fail('the version must look like 1.2.3, not ' + tag.slice(1) + '.');
}

const repo = updateRepo(slug);

checkRepo(repo, tag);

if (spawnSync(process.execPath, [BUILD], { stdio: 'inherit' }).status !== 0) {
  fail('the build did not finish.');
}

if (DRY_RUN) {
  console.log('Dry run, nothing published. ' + tag + ' would be released to ' + repo + '.');
  process.exit(0);
}

run('gh', ['release', 'create', tag, path.join(ROOT, 'dist', slug + '.zip'), '--repo', repo,
  '--target', run('git', ['rev-parse', 'HEAD']), '--title', tag, '--generate-notes']);

console.log('Published ' + tag + ' to ' + repo + '. Sites see it on their next update check.');
