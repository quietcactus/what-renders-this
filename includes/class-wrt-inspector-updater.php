<?php

/**
 * Updates from this plugin's own GitHub releases.
 *
 * The Update URI header points at the plugin's repo, so WordPress skips
 * wordpress.org for this plugin and asks the update_plugins_github.com filter
 * below instead. WordPress compares versions itself, and the per-site
 * "Enable auto-updates" toggle works as for any plugin. The "View details"
 * links are hidden, so sites show no changelog or repo links.
 *
 * The latest version is read from where <repo>/releases/latest redirects
 * (<repo>/releases/tag/v1.2.3) rather than the GitHub API: the API allows 60
 * unauthenticated requests an hour per IP, and shared hosts share IPs. Each
 * answer is cached for 12 hours, a failed check for 1.
 *
 * Releases must be tagged vX.Y.Z (matching the header Version) with
 * what-renders-this.zip attached, as `npm run build` and the README's
 * `gh release create` line produce. The repo must be public.
 */

if (! defined('ABSPATH')) {
  exit;
}

class WRT_Inspector_Updater {

  const SLUG = 'what-renders-this';
  const CACHE = 'wrt_inspector_update_info';

  public static function register(): void {
    add_filter('update_plugins_github.com', [self::class, 'check'], 10, 3);
    add_filter('plugins_api', [self::class, 'details'], 10, 3);
    add_action('upgrader_process_complete', [self::class, 'clear_cache'], 10, 2);
    add_filter('plugin_row_meta', [self::class, 'row_meta'], 10, 2);

    // Core hooks wp_plugin_update_row() at load-plugins.php priority 20, so this runs just after.
    add_action('load-plugins.php', [self::class, 'replace_notice'], 21);
  }

  public static function file(): string {
    return plugin_basename(WRT_INSPECTOR_DIR . self::SLUG . '.php');
  }

  /**
   * The release a releases/latest redirect points at, or null.
   *
   * Only a tag in this plugin's own repo is accepted, so the package can
   * never point the upgrader anywhere else. A repo with no releases
   * redirects to /releases and gets null.
   */
  public static function parse_location($location): ?array {
    $pattern = '#^' . preg_quote(WRT_INSPECTOR_UPDATE_URI, '#') . '/releases/tag/(v?(\d+\.\d+\.\d+))$#';

    if (! is_string($location) || ! preg_match($pattern, $location, $match)) {
      return null;
    }

    return [
      'version' => $match[2],
      'package' => WRT_INSPECTOR_UPDATE_URI . '/releases/download/' . $match[1] . '/' . self::SLUG . '.zip',
    ];
  }

  /**
   * The latest release, from cache or GitHub. Null when unavailable.
   */
  public static function info(): ?array {
    $cached = get_site_transient(self::CACHE);

    // "Check again" on Dashboard > Updates should see a release published minutes ago.
    $forced = is_admin() && ! empty($_GET['force-check']);

    if (is_array($cached) && ! $forced) {
      return $cached['info'];
    }

    $response = wp_remote_head(WRT_INSPECTOR_UPDATE_URI . '/releases/latest', ['timeout' => 10, 'redirection' => 0]);
    $info = null;

    if (! is_wp_error($response) && in_array(wp_remote_retrieve_response_code($response), [301, 302], true)) {
      $info = self::parse_location(wp_remote_retrieve_header($response, 'location'));
    }

    set_site_transient(self::CACHE, ['info' => $info], $info ? 12 * HOUR_IN_SECONDS : HOUR_IN_SECONDS);

    return $info;
  }

  /**
   * Every plugin whose Update URI is on github.com comes through this filter,
   * so anything that isn't this plugin is passed back untouched.
   */
  public static function check($update, $plugin_data, $plugin_file) {
    if (($plugin_data['UpdateURI'] ?? '') !== WRT_INSPECTOR_UPDATE_URI) {
      return $update;
    }

    $info = self::info();

    if (! $info) {
      return $update;
    }

    return [
      'id' => WRT_INSPECTOR_UPDATE_URI,
      'slug' => self::SLUG,
      'version' => $info['version'],
      'url' => WRT_INSPECTOR_UPDATE_URI,
      'package' => $info['package'],
    ];
  }

  /**
   * The "View details" popup, which Dashboard > Updates still links to.
   * Release notes are left out on purpose. It is still answered here, because
   * otherwise WordPress asks wordpress.org about this slug and could show an
   * unrelated plugin's page.
   */
  public static function details($result, $action, $args) {
    if ($action !== 'plugin_information' || ($args->slug ?? '') !== self::SLUG) {
      return $result;
    }

    $info = self::info();

    if (! $info) {
      return $result;
    }

    return (object) [
      'name' => 'What Renders This',
      'slug' => self::SLUG,
      'version' => $info['version'],
      'download_link' => $info['package'],
      'sections' => [
        'description' => '<p>' . esc_html('What Renders This ' . $info['version'] . ' is available.') . '</p>',
      ],
    ];
  }

  /**
   * Drop the "View details" link from a plugin row's meta line. Core gives
   * the link no array key, so it is found by the class that opens the popup.
   *
   * @param array $meta Meta line items, as HTML strings.
   */
  public static function strip_details_link($meta): array {
    return array_values(array_filter((array) $meta, function ($item) {
      return strpos((string) $item, 'open-plugin-details-modal') === false;
    }));
  }

  public static function row_meta($meta, $plugin_file) {
    return $plugin_file === self::file() ? self::strip_details_link($meta) : $meta;
  }

  /**
   * Swap core's update notice on the Plugins screen for one without the
   * "View version x details" link.
   */
  public static function replace_notice(): void {
    $file = self::file();

    if (remove_action('after_plugin_row_' . $file, 'wp_plugin_update_row', 10)) {
      add_action('after_plugin_row_' . $file, [self::class, 'notice_row'], 10, 2);
    }
  }

  /**
   * The update notice row, matching core's markup so the AJAX "Update now"
   * link in updates.js keeps working.
   */
  public static function notice_row($file, $plugin_data): void {
    $current = get_site_transient('update_plugins');

    if (! isset($current->response[$file])) {
      return;
    }

    $response = $current->response[$file];
    $table = _get_list_table('WP_Plugins_List_Table', ['screen' => get_current_screen()]);
    $active = is_network_admin() ? is_plugin_active_for_network($file) : is_plugin_active($file);

    $requires_php = isset($response->requires_php) ? $response->requires_php : null;
    $requires_wp = isset($response->requires) ? $response->requires : null;
    $compatible = is_php_version_compatible($requires_php) && is_wp_version_compatible($requires_wp);

    printf(
      '<tr class="plugin-update-tr%s" id="%s" data-slug="%s" data-plugin="%s">'
        . '<td colspan="%s" class="plugin-update colspanchange">'
        . '<div class="update-message notice inline notice-warning notice-alt"><p>',
      $active ? ' active' : '',
      esc_attr(self::SLUG . '-update'),
      esc_attr(self::SLUG),
      esc_attr($file),
      esc_attr($table->get_column_count())
    );

    $version = esc_html($response->new_version);

    if (! current_user_can('update_plugins')) {
      printf('There is a new version of What Renders This available: %s.', $version);
    } elseif (! $compatible) {
      printf('There is a new version of What Renders This available: %s. It needs a newer version of WordPress or PHP than this site runs.', $version);
    } elseif (empty($response->package)) {
      printf('There is a new version of What Renders This available: %s. Automatic update is unavailable for this plugin.', $version);
    } else {
      printf(
        'There is a new version of What Renders This available: %s. <a href="%s" class="update-link" aria-label="%s">Update now</a>.',
        $version,
        esc_url(wp_nonce_url(self_admin_url('update.php?action=upgrade-plugin&plugin=') . $file, 'upgrade-plugin_' . $file)),
        esc_attr('Update What Renders This now')
      );
    }

    do_action("in_plugin_update_message-{$file}", $plugin_data, $response);

    echo '</p></div></td></tr>';
  }

  /**
   * Drop the cached release after any plugin update, so the next check
   * compares against the version just installed.
   */
  public static function clear_cache($upgrader, $hook_extra): void {
    if (($hook_extra['type'] ?? '') === 'plugin') {
      delete_site_transient(self::CACHE);
    }
  }
}
