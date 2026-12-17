# Edit Ahead

**Make the edits now. Publish them when you’re ready.**

## Get your next update ready in WordPress

Your campaign starts Monday. You can update the landing page on Friday.

With Edit Ahead, open a published post or page, make your changes, and save them as a draft. Visitors still see the current version. Come back to finish the update, publish it when you’re ready, or choose when it should go live.

It works in the WordPress block editor you already use. The next version stays with the original page, so you can pick up where you left off.

## For teams and developers

Editors can prepare changes within their existing WordPress permissions. Scheduling and publishing require publishing access. If the live page and the pending update change the same field differently, the plugin flags it for review. Developers can extend which REST fields participate, and site operators can use their existing WP-Cron setup.

The plugin is authored by [Rob Migchels](https://www.robmigchels.com/) and licensed under GPL-2.0-or-later.

## Requirements

- WordPress 7.2 or later.
- PHP 8.3 or later.
- The WordPress block editor for posts and pages.
- A working WP-Cron setup for scheduled updates.

## Installation and use

Install and activate the plugin in WordPress. In the Posts or Pages list, choose **Create draft changes** on a published item to begin editing a separate version. Choose **Edit draft changes** to reopen saved draft changes.

You can also open a published item in the block editor, make edits and use **Save as draft** or the **Changes** menu in the editor toolbar. When editing draft changes, use **Publish changes now** to publish them immediately. The controls also let you reschedule or discard pending changes. Each post or page can have one pending version.

Scheduled dates use the site's timezone. WP-Cron runs updates when it processes the due event, which may be after the selected time. The original post ID and publication date are retained. If the live and pending versions change the same field differently, the update returns to a draft for review. Block content is compared as one field.

Use WordPress **Preview** to check the draft changes currently open in the editor, including unsaved edits. Preview keeps the live version and any saved draft changes or schedule unchanged. Choose **Save draft** to keep your work; background autosaving is paused while editing draft changes. Previews follow WordPress core's field support, so settings such as a different template or categories may still reflect the live version.

The plugin supports core editorial fields, including title, blocks, excerpt, featured image, slug, author, template, discussion settings, core footnotes, post categories and tags, format and sticky status, and page parent and order where available. Visibility and publication date use WordPress controls. Separate entities, such as synced patterns, use their own save workflow.

Deactivating the plugin returns scheduled updates to a draft. Deleting it through WordPress removes its stored draft changes and scheduled jobs.

## Known limitations

- Scheduled changes run when WP-Cron processes the event. Low-traffic sites or disabled cron can delay them.
- Only one pending version is available per post or page. A scheduled version occupies that slot.
- Block content is compared as a single field. Independent edits to different blocks can therefore require conflict review.
- ACF, Yoast, other plugin-specific fields, and separate entities such as synced patterns require their own integration or save workflow.
- New draft changes start as unsaved editor work. Leaving the editor before saving relies on the editor's unsaved-changes warning.
- Times skipped or repeated during a daylight-saving transition are rejected. Choose an unambiguous time.
- Scheduled updates use the scheduling user's permissions at execution. If access has been removed, the update returns to a draft for review.
- Database locking and rollback use MySQL or MariaDB advisory locks and transactions. External side effects triggered by save hooks cannot be rolled back by the database transaction.

### When a scheduled update has not appeared

- **Still scheduled, but the time has passed:** Check the time in the site's timezone. If it is correct, ask the site administrator to check whether WP-Cron is processing due events. The selected time is when the update becomes due, not necessarily when it runs.
- **Back in draft changes:** Open **Edit draft changes** on the original item and read the notice before scheduling again. Review any edits that overlap with the live version. If the person who scheduled it no longer has publishing access, ask an editor who can publish to review the draft.
- **The original item is no longer published:** Its schedule is paused, and the proposed edits remain a draft. Review them before scheduling again on a published item.

See [Scheduling and conflicts](docs/ARCHITECTURE.md#scheduling-and-conflicts) for how the pending version and its scheduled event are tracked.

## Project structure

- `scheduled-content-changes.php` and `uninstall.php` are the WordPress entry points.
- `includes/domain/` contains field definitions and pending change storage; `includes/rest/` contains the REST controller; `includes/editor/` contains editor and preview integration.
- `src/editor/` contains editor JavaScript, `assets/` contains static assets, and `build/` contains the production editor bundle.
- `tests/integration/` contains PHPUnit tests; `tests/manual/` contains the WP-CLI development-site check.

## Development

The plugin repository is located at `web/app/plugins/scheduled-content-changes` in the local Bedrock project. The Lando site is configured at `https://pagechanges.lndo.site/`. The project supplies PHP 8.5, Node 22, WP-CLI, and WordPress Coding Standards. Check the installed WordPress version before compatibility testing.

From the Bedrock project root, run:

```sh
lando phpcs --standard=WordPress --extensions=php web/app/plugins/scheduled-content-changes
lando node --check web/app/plugins/scheduled-content-changes/build/editor.js
```

The editor entry point is `src/editor.js`, with modules in `src/editor/`. Run `npm run build` to produce the single script loaded by WordPress, or `npm start` to rebuild while developing. Commit the generated files in `build/` with the source changes. For release checks, run WordPress Plugin Check and test the installable package on a supported WordPress version. Keep `readme.txt` as the WordPress.org directory readme.

On a development site with the plugin active, run `lando wp eval-file web/app/plugins/scheduled-content-changes/tests/manual/preview.php` from the Bedrock root for isolated preview regression checks. The script creates and removes temporary posts, pages, and a user.

See [Architecture](docs/ARCHITECTURE.md) for storage, scheduling, and the field extension point. See [AGENTS.md](AGENTS.md) for contributor guidance.

### Automated tests and build tooling

Run `composer install` and `npm install` in the plugin directory. Composer installs PHPUnit, the WordPress test library, and its PHPUnit polyfills. The integration suite also needs a WordPress core installation and a **dedicated, disposable database**: the WordPress test bootstrap installs tables and can delete test tables in that database.

In the enclosing Lando project, `npm test` uses the existing dedicated `edit_ahead_test` database and runs PHPUnit in the PHP service. Create that database and grant the Lando database user access before the first run. For other environments, set `WP_TESTS_CORE_DIR` to the WordPress core directory and `WP_TESTS_DB_NAME` to the dedicated database name. Set `WP_TESTS_DB_HOST`, `WP_TESTS_DB_USER`, and `WP_TESTS_DB_PASSWORD` for its connection, then run `npm test` (or `composer test`) from the plugin directory. `tests/wp-tests-config.php` reads these variables; `WP_TESTS_CONFIG_FILE_PATH` can point to an alternative WordPress test configuration, and `WP_TESTS_DIR` can override the Composer-installed test library. Run the command in an environment with PHP's `mysqli` extension enabled. The existing WP-CLI preview script remains available for development-site checks.

`npm run build` uses WordPress scripts to produce the bundle in `build/`.
