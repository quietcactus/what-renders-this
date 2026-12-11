<?php

/**
 * Checks for the updater's pure helpers. No WordPress required.
 * Run: php includes/tests/test-updater.php
 */

define('ABSPATH', true);
define('WRT_INSPECTOR_UPDATE_URI', 'https://github.com/quietcactus/what-renders-this');

require __DIR__ . '/../class-wrt-inspector-updater.php';

$repo = WRT_INSPECTOR_UPDATE_URI;
$cases = [
  'tag with v' => [$repo . '/releases/tag/v1.2.3', ['version' => '1.2.3', 'package' => $repo . '/releases/download/v1.2.3/what-renders-this.zip']],
  'tag without v' => [$repo . '/releases/tag/1.2.3', ['version' => '1.2.3', 'package' => $repo . '/releases/download/1.2.3/what-renders-this.zip']],
  'no releases yet' => [$repo . '/releases', null],
  'pre-release tag' => [$repo . '/releases/tag/v1.2.3-beta', null],
  'another repo' => ['https://github.com/someone-else/what-renders-this/releases/tag/v9.9.9', null],
  'repo name prefix' => [$repo . '-evil/releases/tag/v9.9.9', null],
  'no header' => ['', null],
  'repeated header' => [[$repo . '/releases/tag/v1.2.3'], null],
];

$failed = 0;

foreach ($cases as $label => [$location, $expected]) {
  $actual = WRT_Inspector_Updater::parse_location($location);

  if ($actual !== $expected) {
    $failed++;
    echo "FAIL {$label}\n  expected: " . var_export($expected, true) . "\n  actual:   " . var_export($actual, true) . "\n";
  }
}

$meta = ['Version 0.1.0', '<a href="#" class="thickbox open-plugin-details-modal">View details</a>', 'By Your Name'];

if (WRT_Inspector_Updater::strip_details_link($meta) !== ['Version 0.1.0', 'By Your Name']) {
  $failed++;
  echo "FAIL strip details link\n";
}

echo $failed ? "{$failed} failed\n" : (count($cases) + 1) . " passed\n";
exit($failed ? 1 : 0);
