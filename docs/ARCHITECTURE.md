# Architecture

## Components

The plugin bootstrap, `scheduled-content-changes.php`, loads the classes and registers the REST, editor, cron, lifecycle, and list-table hooks.

- `includes/editor/class-editor.php` enqueues editor assets, prints the Gutenberg SVG symbols, and adds **New concept** or **Edit concept** to eligible Posts and Pages rows.
- `src/editor/` integrates with the WordPress editor and core data stores. It displays actions in document settings, notices, and dialogs, and keeps concept edits in the editor until the user saves them.
- `includes/rest/class-controller.php` exposes the pending-version REST resource and coordinates published-post REST updates with the plugin's lock.
- `includes/domain/class-fields.php` defines supported fields, reads edit-context values, validates changes, and builds the core REST update request.
- `includes/domain/class-changes.php` stores pending versions, detects conflicts, manages WP-Cron, and applies updates.
- `uninstall.php` clears plugin metadata and scheduled hooks on uninstall, including across sites on multisite.

## Pending versions and editor flow

Each published post or page can have one pending version stored in protected post meta under `_scheduled_content_changes`. The stored array contains `changes`, corresponding live `base` values, a UUID `version`, `scheduled_at` as a UTC Unix timestamp or zero for a concept, the scheduling `user_id`, and an `issue` code.

The editor loads the current live values and pending version from the plugin REST endpoint. When a pending version is opened, its values are overlaid on the editor's record. The plugin locks normal post saving and pauses server and browser autosave timers while that version is being edited. Explicit core Preview autosaves remain allowed. Timer settings are restored when leaving concept mode or unmounting the editor. **New concept** enters the same protected editing mode without storing an empty pending version. Saving or scheduling sends a patch and the live values the editor observed. The server rejects stale version tokens and live values that changed since they were observed.

`includes/editor/class-preview.php` coordinates core autosave requests with the existing per-post database lock. Scoped editor middleware adds `X-Edit-Ahead-Preview: 1` only to explicit concept preview autosaves. These requests retain core REST permissions, require a published editable parent, and reject another user's editing lock. Core controls preview rendering and field support; the pending version and schedule are never saved by Preview.

Preview revisions carry a private `_edit_ahead_preview` fingerprint of their post fields and revisioned metadata. Only matching revisions are omitted from recovery notices. Authenticated `DELETE /scheduled-content-changes/v1/posts/{id}/preview` removes only the current user's unchanged tagged revision under the same database lock. Initialization, concept saves, publish/discard actions, and return to live perform cleanup before changing editor state; failures preserve the editor contents and can be retried. Ordinary autosaves clear stale preview state before writing and remove the marker. Unmounting clears cached preview links, and the next editor initialization cleans up remaining temporary revisions. Genuine autosaves and revisions changed since tagging are preserved.

Core stores one autosave per user and post. If a genuine recovery autosave already exists, preview is refused until that recovery work is restored or removed; otherwise creating the preview would overwrite it.

The list-table links carry a one-time editor intent. The server passes the intent to the editor because WordPress normalizes the editor URL during startup. The normal edit permission and block-editor eligibility checks apply.

## REST and permissions

The editor resource is `/scheduled-content-changes/v1/posts/{id}`. GET returns the live field values, field labels and paths, pending state, conflict paths, publishing capability, and site timezone. POST accepts `concept`, `schedule`, `unschedule`, `publish`, and `discard` actions, together with a version token and the values required for the action.

The read-only `/scheduled-content-changes/v1/posts/{id}/compare` resource requires the pending version token and the same editing permissions. Under the post lock it compares that version with current live values, returning core text diffs for title and content, labels for other changed fields, and identifiers for unavailable fields. It does not create revisions or alter the pending version. The editor requires a saved pending version and no unsaved edits before requesting comparison.

The resource checks that the item is a published post or page, supports the block editor, and can be edited by the current user. Scheduling and publishing also require the post type's publish capability. Field preparation uses the core post REST controller's permission checks and validation. Browser requests use WordPress REST authentication.

## Scheduling and conflicts

Scheduling converts a future site-local wall time to a UTC timestamp. Invalid, past, ambiguous, and nonexistent daylight-saving times are rejected. The single WP-Cron event `scheduled_content_changes_apply` carries the post ID and pending UUID. Replacing a schedule creates a new version and clears the previous event.

At execution, the handler obtains a database advisory lock for the post, checks that the event still matches the pending version, and runs under the scheduling user's current permissions. A repeated or obsolete event does not apply the version again. Lock or storage errors can cause a retry.

For each changed field, conflict detection compares the saved base, current live value, and proposed value. Changes to other fields survive. A conflicting, invalid, unauthorized, or failed update is returned to concept with an issue for review. The handler applies valid changes through the core REST update path inside a database transaction, verifies the resulting fields, and clears the pending version. The lock also wraps normal REST updates to published posts and pages.

Taking an item out of published status pauses its schedule. Deactivation pauses scheduled updates, and permanent deletion clears the item's event. WP-Cron execution depends on the site's cron configuration and traffic or external scheduler.

## Extending fields

The `robmigchels_scheduled_content_changes_fields` filter receives field definitions and the `WP_Post`. Keys are dot-separated paths in the editor and core REST update request. A definition supplies a translated `label`, an edit-context response path in `read`, and a JSON `schema`. Additional fields require an `authorize` callback accepting the post ID and value. An optional `sanitize` callback accepts the value and post ID and returns a normalized value or `WP_Error`.

Register the writable field with WordPress REST before adding the definition. Its normal REST update callback runs when changes are applied. The core definitions and hook DocBlock in `includes/domain/class-fields.php` are the reference for the contract. ACF and Yoast integrations are not bundled.
