<?php
/**
 * Temporary core preview revisions for concept editing.
 *
 * @package EditAhead
 */

namespace RobMigchels\EditAhead;

use WP_Block_Editor_Context;
use WP_Error;
use WP_Post;
use WP_REST_Request;
use WP_REST_Response;

/**
 * Keeps concept previews out of the live editor's recovery workflow.
 *
 * @since 0.1.0
 */
final class Preview {

	/**
	 * Private revision metadata containing the last preview fingerprint.
	 *
	 * @var string
	 */
	public const META = '_edit_ahead_preview';

	/**
	 * Registers authenticated cleanup for the current user's preview.
	 *
	 * @since 0.1.0
	 */
	public static function register(): void {
		register_rest_route(
			'scheduled-content-changes/v1',
			'/posts/(?P<id>[\d]+)/preview',
			array(
				'methods'             => 'DELETE',
				'permission_callback' => array( Controller::class, 'permissions' ),
				'callback'            => static fn ( WP_REST_Request $request ) => Changes::locked( (int) $request['id'], static fn () => self::cleanup( (int) $request['id'] ) ),
				'args'                => array(
					'id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
				),
			)
		);
	}

	/**
	 * Fingerprints revision fields and revisioned metadata, including modification time.
	 *
	 * @param WP_Post $revision     Autosave revision.
	 * @param bool    $include_time Whether modification times participate.
	 * @return string Fingerprint of the revision's current values.
	 */
	private static function fingerprint( WP_Post $revision, bool $include_time = true ): string {
		$record = $revision->to_array();
		if ( ! $include_time ) {
			unset( $record['post_modified'], $record['post_modified_gmt'], $record['post_date'], $record['post_date_gmt'] );
		}
		$values = array( $record );
		$parent = get_post( $revision->post_parent );
		foreach ( wp_post_revision_meta_keys( $parent ? $parent->post_type : 'post' ) as $key ) {
			$values[ $key ] = get_post_meta( $revision->ID, $key, false );
		}
		return hash( 'sha256', wp_json_encode( $values ) );
	}

	/**
	 * Checks that an autosave is still exactly the preview we created.
	 *
	 * @param WP_Post $revision Autosave revision.
	 * @return bool Whether the preview marker is current.
	 */
	private static function is_preview( WP_Post $revision ): bool {
		$marker = get_post_meta( $revision->ID, self::META, true );
		return is_string( $marker ) && hash_equals( $marker, self::fingerprint( $revision ) );
	}

	/**
	 * Deletes only the current user's unchanged preview revision.
	 *
	 * @param int $post_id Parent post ID.
	 * @return WP_REST_Response|WP_Error Cleanup result.
	 */
	public static function cleanup( int $post_id ): WP_REST_Response|WP_Error {
		$revision = wp_get_post_autosave( $post_id, get_current_user_id() );
		if ( $revision && self::is_preview( $revision ) && ! wp_delete_post_revision( $revision->ID ) ) {
			return new WP_Error( 'edit_ahead_preview_cleanup', __( 'Could not clear the temporary preview. Your edits are still here. Try again.', 'edit-ahead' ), array( 'status' => 500 ) );
		}
		return new WP_REST_Response( null, 204 );
	}

	/**
	 * Serializes autosaves with cleanup and marks explicit concept previews.
	 *
	 * Core has already checked REST permissions before this filter runs.
	 *
	 * @param mixed           $result  Existing dispatch override.
	 * @param WP_REST_Request $request Incoming REST request.
	 * @param string          $route   Matched route expression.
	 * @param array           $handler REST handler.
	 * @return mixed Core autosave response or an error.
	 */
	public static function dispatch( mixed $result, WP_REST_Request $request, string $route, array $handler ): mixed {
		if ( null !== $result || 'POST' !== $request->get_method() || ! preg_match( '#^/wp/v2/(?:posts|pages)/(\d+)/autosaves$#D', $request->get_route(), $matches ) ) {
			return $result;
		}
		$post_id = (int) $matches[1];
		return Changes::locked(
			$post_id,
			static function () use ( $post_id, $request, $handler ) {
				$preview = '1' === $request->get_header( 'X-Edit-Ahead-Preview' );
				if ( $preview ) {
					$post = Controller::editable_post( $post_id );
					if ( is_wp_error( $post ) ) {
						return $post;
					}
					require_once ABSPATH . 'wp-admin/includes/post.php';
					if ( wp_check_post_lock( $post_id ) ) {
						return new WP_Error( 'edit_ahead_preview_locked', __( 'Another user is editing this post. Try Preview again after they finish.', 'edit-ahead' ), array( 'status' => 409 ) );
					}
				} else {
					$cleanup = self::cleanup( $post_id );
					if ( is_wp_error( $cleanup ) ) {
						return $cleanup;
					}
				}
				$before      = wp_get_post_autosave( $post_id, get_current_user_id() );
				$hash        = $before ? self::fingerprint( $before, false ) : '';
				$was_preview = $before && self::is_preview( $before );
				if ( $preview && $before && ! $was_preview ) {
					return new WP_Error( 'edit_ahead_preview_autosave', __( 'A recovery autosave already exists for this post. Restore or remove it before previewing draft changes.', 'edit-ahead' ), array( 'status' => 409 ) );
				}
				$result      = call_user_func( $handler['callback'], $request );
				if ( ! is_wp_error( $result ) ) {
					$after = wp_get_post_autosave( $post_id, get_current_user_id() );
					if ( $after ) {
						$next = self::fingerprint( $after );
						if ( $preview && ( self::fingerprint( $after, false ) !== $hash || $was_preview ) ) {
							update_metadata( 'post', $after->ID, self::META, $next );
						} elseif ( ! $preview ) {
							delete_metadata( 'post', $after->ID, self::META );
						}
					}
				}
				return $result;
			},
			static function () use ( $post_id, $request, $handler ) {
				$revision = wp_get_post_autosave( $post_id, get_current_user_id() );
				if ( '1' === $request->get_header( 'X-Edit-Ahead-Preview' ) || ( $revision && self::is_preview( $revision ) ) ) {
					return new WP_Error( 'scc_busy', __( 'This post is being saved. Try again in a moment.', 'edit-ahead' ), array( 'status' => 409 ) );
				}
				return call_user_func( $handler['callback'], $request );
			}
		);
	}

	/**
	 * Omits recovery UI for temporary previews without hiding genuine autosaves.
	 *
	 * @param array                   $settings Editor settings.
	 * @param WP_Block_Editor_Context $context  Editor context.
	 * @return array Editor settings.
	 */
	public static function settings( array $settings, WP_Block_Editor_Context $context ): array {
		if ( $context->post && ! empty( $settings['autosave']['editLink'] ) ) {
			$args = array();
			wp_parse_str( (string) wp_parse_url( $settings['autosave']['editLink'], PHP_URL_QUERY ), $args );
			$revision = get_post( (int) ( $args['revision'] ?? 0 ) );
			if ( $revision && (int) $revision->post_parent === $context->post->ID && self::is_preview( $revision ) ) {
				unset( $settings['autosave'] );
			}
		}
		return $settings;
	}
}
