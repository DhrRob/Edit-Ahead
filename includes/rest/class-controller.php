<?php
/**
 * Editor REST endpoints.
 *
 * @package EditAhead
 */

namespace RobMigchels\EditAhead;

use WP_Error;
use WP_Post;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

/**
 * Connects the block editor to pending changes.
 *
 * @since 0.1.0
 */
final class Controller {

	/**
	 * Registers the pending changes resource.
	 *
	 * @since 0.1.0
	 */
	public static function register(): void {
		register_rest_route(
			'scheduled-content-changes/v1',
			'/posts/(?P<id>[\d]+)/compare',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'permission_callback' => array( self::class, 'permissions' ),
				'callback'            => array( self::class, 'compare' ),
				'args'                => array(
					'version' => array(
						'type'      => 'string',
						'required'  => true,
						'maxLength' => 36,
					),
				),
			)
		);
		register_rest_route(
			'scheduled-content-changes/v1',
			'/posts/(?P<id>[\d]+)',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'permission_callback' => array( self::class, 'permissions' ),
					'callback'            => array( self::class, 'read' ),
				),
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'permission_callback' => array( self::class, 'permissions' ),
					'callback'            => array( self::class, 'update' ),
					'args'                => array(
						'action'   => array(
							'type'     => 'string',
							'enum'     => array( 'concept', 'schedule', 'unschedule', 'publish', 'discard' ),
							'required' => true,
						),
						'version'  => array(
							'type'      => 'string',
							'maxLength' => 36,
							'required'  => true,
						),
						'changes'  => array(
							'type'                 => 'object',
							'additionalProperties' => true,
							'default'              => array(),
						),
						'base'     => array(
							'type'                 => 'object',
							'additionalProperties' => true,
							'default'              => array(),
						),
						'date'     => array(
							'type'      => 'string',
							'maxLength' => 16,
							'default'   => '',
						),
						'reviewed' => array(
							'type'    => 'boolean',
							'default' => false,
						),
					),
				),
				'args' => array(
					'id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
				),
			)
		);
	}

	/**
	 * Compares a saved pending version with the current live values.
	 *
	 * @param WP_REST_Request $request Comparison request.
	 * @return WP_REST_Response|WP_Error Comparison or error.
	 */
	public static function compare( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$post = self::editable_post( (int) $request['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		return Changes::locked(
			$post->ID,
			static function () use ( $request, $post ) {
				$post = self::editable_post( $post->ID );
				if ( is_wp_error( $post ) ) {
					return $post;
				}
				$pending = Changes::get( $post->ID );
				if ( ! $pending || $pending['version'] !== $request['version'] ) {
					return new WP_Error( 'scc_stale', __( 'The pending changes have changed. Reopen them and try again.', 'edit-ahead' ), array( 'status' => 409 ) );
				}
				$fields      = Fields::definitions( $post );
				$live        = Fields::read( $post, $fields );
				$diffs       = array();
				$other       = array();
				$unavailable = array();
				foreach ( $pending['changes'] as $key => $value ) {
					if ( ! array_key_exists( $key, $live ) || ! isset( $fields[ $key ] ) ) {
						$unavailable[] = $key;
						continue;
					}
					if ( Fields::comparable( $key, $value ) === $live[ $key ] ) {
						continue;
					}
					if ( in_array( $key, array( 'title', 'content' ), true ) ) {
						$diffs[ $key ] = wp_text_diff(
							(string) $live[ $key ],
							(string) $value,
							array(
								'show_split_view' => true,
								'title_left'      => esc_html__( 'Live version', 'edit-ahead' ),
								'title_right'     => esc_html__( 'Draft changes', 'edit-ahead' ),
							)
						);
					} else {
						$other[] = $fields[ $key ]['label'];
					}
				}
				return new WP_REST_Response(
					array(
						'diffs'       => (object) $diffs,
						'other'       => $other,
						'unavailable' => $unavailable,
					),
					200,
					array( 'Cache-Control' => 'private, no-store' )
				);
			}
		);
	}

	/**
	 * Verifies access to an item on the pending changes route.
	 *
	 * @since 0.1.0
	 *
	 * @param WP_REST_Request $request Incoming REST request.
	 * @return true|WP_Error Whether access was granted.
	 */
	public static function permissions( WP_REST_Request $request ): true|WP_Error {
		$post = self::editable_post( (int) $request['id'] );
		return is_wp_error( $post ) ? $post : true;
	}

	/**
	 * Finds a published post or page that the current user can edit in the block editor.
	 *
	 * @since 0.1.0
	 *
	 * @param int $post_id Post ID.
	 * @return WP_Post|WP_Error Editable post or an error.
	 */
	public static function editable_post( int $post_id ): WP_Post|WP_Error {
		$post = get_post( $post_id );

		if ( ! $post || ! in_array( $post->post_type, array( 'post', 'page' ), true ) || 'publish' !== $post->post_status ) {
			return new WP_Error( 'scc_post_unavailable', __( 'Pending changes are available for published posts and pages.', 'edit-ahead' ), array( 'status' => 404 ) );
		}

		if ( ! current_user_can( 'edit_post', $post_id ) ) {
			return new WP_Error( 'scc_edit_forbidden', __( 'You cannot edit this post.', 'edit-ahead' ), array( 'status' => rest_authorization_required_code() ) );
		}

		if ( ! use_block_editor_for_post( $post ) ) {
			return new WP_Error( 'scc_editor_unavailable', __( 'Open this post in the block editor to manage pending changes.', 'edit-ahead' ), array( 'status' => 400 ) );
		}

		return $post;
	}

	/**
	 * Checks whether the current user may publish changes.
	 *
	 * @since 0.1.0
	 *
	 * @param WP_Post $post Post being edited.
	 * @return bool Whether publication is allowed.
	 */
	public static function can_publish( WP_Post $post ): bool {
		$type = get_post_type_object( $post->post_type );
		return current_user_can( $type->cap->publish_posts ) && current_user_can( 'edit_post', $post->ID );
	}

	/**
	 * Returns pending changes and the values currently on the live post.
	 *
	 * @since 0.1.0
	 *
	 * @param WP_REST_Request $request Incoming REST request.
	 * @return WP_REST_Response|WP_Error Editor state or an error.
	 */
	public static function read( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$post = self::editable_post( (int) $request['id'] );

		if ( is_wp_error( $post ) ) {
			return $post;
		}

		$fields  = Fields::definitions( $post );
		$live    = Fields::read( $post, $fields );
		$pending = Changes::get( $post->ID );
		$version = null;

		if ( $pending ) {
			$saved_by = ! empty( $pending['saved_at'] ) && self::has_multiple_page_editors() ? get_userdata( $pending['user_id'] ) : false;
			$version  = array(
				'version'     => $pending['version'],
				'changes'     => (object) $pending['changes'],
				'conflicts'   => Changes::conflicts( $pending, $live ),
				'savedAt'     => ! empty( $pending['saved_at'] ) ? gmdate( DATE_ATOM, $pending['saved_at'] ) : null,
				'savedBy'     => $saved_by ? $saved_by->display_name : null,
				'scheduledAt' => $pending['scheduled_at'] ? gmdate( DATE_ATOM, $pending['scheduled_at'] ) : null,
				'issue'       => $pending['issue'],
			);
		}

		$editor_fields = array();
		foreach ( array_keys( $live ) as $key ) {
			$editor_fields[ $key ] = array(
				'label' => $fields[ $key ]['label'],
				'read'  => $fields[ $key ]['read'],
			);
		}

		return new WP_REST_Response(
			array(
				'pending'    => $version,
				'live'       => (object) $live,
				'fields'     => (object) $editor_fields,
				'canPublish' => self::can_publish( $post ),
				'timezone'   => wp_timezone_string(),
			),
			200,
			array( 'Cache-Control' => 'private, no-store' )
		);
	}

	/**
	 * Checks whether at least two site accounts can edit pages.
	 *
	 * Query candidates in small batches because role membership can be overridden
	 * by an individual user's capabilities or a capability filter.
	 *
	 * @return bool Whether attribution is useful on this site.
	 */
	private static function has_multiple_page_editors(): bool {
		$count  = 0;
		$offset = 0;
		do {
			$users = get_users(
				array(
					'capability'  => 'edit_pages',
					'fields'      => 'ID',
					'number'      => 20,
					'offset'      => $offset,
					'count_total' => false,
				)
			);
			foreach ( $users as $user_id ) {
				if ( user_can( $user_id, 'edit_pages' ) && ++$count >= 2 ) {
					return true;
				}
			}
			$offset += count( $users );
		} while ( 20 === count( $users ) );

		return false;
	}

	/**
	 * Handles an editor action and returns the resulting state.
	 *
	 * @since 0.1.0
	 *
	 * @param WP_REST_Request $request Incoming REST request.
	 * @return WP_REST_Response|WP_Error Editor state or an error.
	 */
	public static function update( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$post_id = (int) $request['id'];
		return Changes::locked(
			$post_id,
			static function () use ( $post_id, $request ) {
				$result = Changes::update( $post_id, $request );
				return is_wp_error( $result ) ? $result : self::read( $request );
			}
		);
	}

	/**
	 * Coordinates normal REST saves with scheduled updates for the same post.
	 *
	 * @since 0.1.0
	 *
	 * @param mixed           $result  Existing dispatch override, if provided.
	 * @param WP_REST_Request $request Incoming REST request.
	 * @param string          $route   Matched REST route expression.
	 * @param array           $handler Matched REST handler after permission checks.
	 * @return mixed REST handler response or the existing override.
	 */
	public static function lock_live_update( mixed $result, WP_REST_Request $request, string $route, array $handler ): mixed {
		if (
			null !== $result ||
			! in_array( $request->get_method(), array( 'POST', 'PUT', 'PATCH', 'DELETE' ), true ) ||
			! preg_match( '#^/wp/v2/(?:posts|pages)/\d+$#D', $request->get_route() )
		) {
			return $result;
		}

		$post = get_post( (int) $request['id'] );
		if ( ! $post || 'publish' !== $post->post_status ) {
			return $result;
		}

		$update = static fn () => call_user_func( $handler['callback'], $request );
		return Changes::locked(
			$post->ID,
			$update,
			static fn () => Changes::get( $post->ID ) ? new WP_Error( 'scc_busy', __( 'This post is being saved. Try again in a moment.', 'edit-ahead' ), array( 'status' => 409 ) ) : $update()
		);
	}
}
