=== Edit Ahead ===
Contributors: dhrrob
Tags: editorial workflow, scheduling, block editor, posts, pages
Requires at least: 7.2
Tested up to: 7.2
Requires PHP: 8.3
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Make the edits now. Publish them when you’re ready.

== Description ==

Get your next update ready in WordPress.

Your campaign starts Monday. You can update the landing page on Friday.

With Edit Ahead, open a published post or page, make your changes, and save them as a draft. Visitors still see the current version. Come back to finish the update, publish it when you’re ready, or choose when it should go live.

It works in the WordPress block editor you already use. The next version stays with the original page, so you can pick up where you left off.

= For teams and developers =

Editors can prepare changes within their existing WordPress permissions. Scheduling and publishing require publishing access. If the live page and the pending update change the same field differently, the plugin flags it for review. Developers can extend which REST fields participate, and site operators can use their existing WP-Cron setup.

== Known limitations ==

* WP-Cron applies updates when its event runs, which can be later than the selected time.
* Each post or page has one pending version. Block content is compared as a single field.
* ACF, Yoast, and other plugin-specific fields need an integration. Separate entities such as synced patterns use their own save workflow.
* Times skipped or repeated during daylight-saving transitions are rejected.
* If the scheduling user loses publishing access, the update returns to a draft.

== Installation ==

1. Install and activate Edit Ahead.
2. Open a published post or page in the block editor.
3. Edit the post, then choose **Save as draft** in the editor toolbar, or open **Changes** and choose **Schedule changes**. When editing draft changes, use **Publish changes now** to publish them immediately.

== Frequently Asked Questions ==

= Can I preview draft changes? =

Yes. Open the draft changes and use WordPress Preview to see the current editor contents, including unsaved edits. Preview leaves the live version, saved draft changes, and schedule unchanged. Choose Save draft to keep your work; background autosaving is paused while editing draft changes. Preview uses WordPress core's field support; settings such as templates and categories may still show their live values.

= Can I compare draft changes with the live version? =

Choose Compare changes in the Changes menu to see a text comparison of the title and content. Other changed settings are listed by name. Save or undo any unsaved edits before comparing; a saved pending version is required. Comparing does not publish changes or modify a schedule.

= When will a scheduled update go live? =

A notice in the live editor lets you open scheduled changes. Use **Remove schedule** in the Changes actions to stop automatic publication and keep the changes as a draft. WordPress applies scheduled updates when WP-Cron runs on or after the selected time. The site timezone is shown in the date picker. The original publication date stays the same.

= What happens if the live post changes in the meantime? =

Changes to separate fields are preserved. When the live version and the pending version change the same field to different values, the pending update returns to a draft for review. Block content is treated as one field.

= Which fields are supported? =

The plugin supports core post and page fields such as title, block content, excerpt, featured image, slug, author, template, discussion settings, core footnotes, post terms, format, sticky status, and page parent and order where available. Visibility and the original publication date use the usual WordPress controls. Edits to separate entities such as synced patterns are saved through their own WordPress workflow.

= Can another plugin add fields? =

Yes. Use the `robmigchels_scheduled_content_changes_fields` filter documented in `includes/domain/class-fields.php`. Register the writable post REST field first. Add a field definition keyed by its dot-separated editor attribute path, with a translated `label`, an edit-context REST response path as `read`, a JSON `schema`, and an `authorize` callback. Use `sanitize` for field-specific normalization when needed. WordPress calls the field's normal REST update callback when applying changes.

= What happens when I deactivate or delete the plugin? =

Deactivation returns scheduled updates to a draft. Deleting the plugin through WordPress removes its stored draft changes. Changes that already went live stay published.

== Changelog ==

= 0.1.0 =
* Initial pre-release with draft changes and scheduled updates for published posts and pages.
