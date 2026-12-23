=== What Renders This ===
Contributors: quietcactus
Tags: developer, debug, templates, acf, theme
Requires at least: 6.0
Tested up to: 7.0
Requires PHP: 7.4
Stable tag: 1.3.2
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Dev-only frontend inspector: which template rendered this page, the route, the ACF groups attached, and every theme partial that fired.

== Description ==

A URL comes in on a ticket. You still have to work out which file to open.

What Renders This adds an admin bar node on the frontend. Click it and a panel answers four questions about the page you are looking at:

* **Route** — which `is_*` conditionals matched, the queried object class, the object ID, the post type.
* **Template** — the resolved template as a theme-relative path, the `_wp_page_template` assignment, and every candidate the template hierarchy considered, with the winner flagged.
* **ACF** — the field groups whose location rules match this post, each with its local-JSON file and its field list. Optional; the section hides itself when ACF is not active.
* **Partials** — every theme file included during the render, in first-inclusion order.

**Copy context** puts the whole report on the clipboard as markdown, which pastes straight into an AI coding assistant as starting context.

= How the partial tracer works =

Themes pull partials with raw `include(locate_template('includes/include-banner.php'))`. WordPress fires no action for that, and `locate_template()` has no filter, so there is nothing to hook.

The tracer works one level below WordPress instead, at the PHP language level. It snapshots `get_included_files()` at `template_redirect` priority 0, snapshots it again at `wp_footer` priority `PHP_INT_MAX`, subtracts the two, and keeps only files under the parent or child theme directory. That catches `include`, `require` and `get_template_part()` uniformly, because all three end up in the same PHP include table.

= Who sees it =

The only gate is the `manage_options` capability. There is no environment check and nothing to define — activate it and it works.

That is deliberate. Everything the panel shows is already in front of that user in the dashboard, the inspector makes no database writes, and an environment gate would have silently disabled the plugin on managed hosts, which report `production` from `wp_get_environment_type()` for staging and development installs alike.

The plugin also skips admin screens, AJAX, REST, cron and WP-CLI. It is frontend only.

= Privacy and data =

No settings, no tables, no tracking. The inspector stores nothing and sends nothing.

The update check asks github.com for the latest release of this plugin and caches the answer in a site transient, for up to 12 hours. It sends no page or field data, but WordPress includes its version and the site's address in the request, as it does by default. When you update, WordPress downloads the zip from GitHub.

= Known limits =

* **First-inclusion order, not render order.** `get_included_files()` lists each file once, so a partial pulled in by six modules appears a single time, at its first inclusion point.
* **The footer is the boundary.** Files included after `wp_footer` are missed.
* **Full-page caching.** If a cached page is served, PHP never runs and the inline panel is whatever was cached.
* **Non-post contexts.** Archives, search and 404 have no post ID, so ACF location rules do not apply. The panel says so rather than rendering an empty section.

== Installation ==

1. Upload the plugin folder to `/wp-content/plugins/`, or install it through **Plugins → Add New**.
2. Activate **What Renders This** in **Plugins**.
3. Visit any frontend page as a user with `manage_options` and click the **What Renders This** node in the admin bar.

There is nothing to configure.

== Frequently Asked Questions ==

= Does this run on production? =

It runs wherever it is activated, for `manage_options` users only. To install it but keep it dormant, define a constant:

`define('WRT_INSPECTOR', false);`

Or gate it conditionally with a filter, which runs last and wins:

`add_filter('wrt_inspector_enabled', function ($enabled) { return wp_get_environment_type() !== 'production'; });`

= Why does the plugin send no-cache headers? =

The panel renders inline in the page HTML. A misconfigured full-page cache could otherwise store an administrator's response and serve the panel — template paths, ACF group names, local-JSON paths — to anonymous visitors. So `nocache_headers()` is sent on `send_headers` whenever the gate passes, which is only ever for a logged-in administrator.

= Do I need ACF? =

No. ACF is optional. The ACF section of the panel hides itself when ACF is not active.

= Does it show ACF field values? =

Not by default, and they are not fetched server-side at all unless asked for. Add `?wrt-inspect-values=1` to the URL, or use the **show values** link in the ACF section, to include values for that one request. Field values are live client content, which is why this is opt-in per request rather than a saved preference.

= The theme hides the admin bar. Can I still open the panel? =

Yes. Add `?wrt-inspect=1` to the URL and the panel renders already open, independent of the admin bar.

= Why is the partial list missing a file I know was included? =

Either it was included after `wp_footer`, or it lives outside the parent and child theme directories, or it had already been included earlier in the request. See **Known limits** in the description.

== Screenshots ==

1. The admin bar node, with the resolved template in its tooltip.
2. The panel open on a custom post type single: route, template candidates, ACF groups, partial chain.
3. The template section, showing every hierarchy candidate with the winner flagged.
4. The copied markdown report pasted into an AI coding assistant.

== Changelog ==

= 1.3.2 =
* Added updates from the plugin's GitHub releases, through the normal Plugins screen.
* Fixed the 1.3.1 release reporting itself as 1.3.0, which made sites keep offering the same update.

= 1.3.0 =
* Fixed the "Copy context" and close buttons going unreadable on hover when a theme sets a light `button:hover` text color. Hover is now white on near-black.
* Restored a visible keyboard focus ring on panel buttons and links.
* The copied report now includes the object type, body classes, every template the hierarchy considered, the viewport size at copy time, and the theme and plugin stylesheets and scripts printed on the page.
* The copied report now lists repeater and group sub fields, and for flexible content the layouts used on the page in order plus each layout's fields.

= 1.2.2 =
* Updated "Tested up to" to 7.0.
* Silenced a nonce-verification warning on the panel's read-only `$_GET` toggle; no form data is processed and no state changes.

= 1.2.1 =
* Fixed the license: the shipped license file was MIT while the plugin header declared GPL-2.0-or-later. The file is now the GPL-2.0 text.
* Reconciled the slug. The plugin directory and main file are now `what-renders-this`, matching the repository. The `wrt_` / `WRT_` code prefix is unchanged.
* Added `readme.txt`.

= 1.2.0 =
* Updated the admin bar node label and tooltip.

= 1.1.0 =
* The inspector now runs by default rather than gating on `wp_get_environment_type()`. Managed hosts report `production` for staging and development installs, which made the environment gate unreliable. The `manage_options` capability check is unchanged, and the `WRT_INSPECTOR` constant and `wrt_inspector_enabled` filter remain available for turning it off.

= 1.0.0 =
* Initial release.

== Upgrade Notice ==

= 1.2.1 =
The plugin directory has been renamed from `wrt-inspector` to `what-renders-this`. If you installed it manually, delete the old folder after installing this version, then reactivate.
