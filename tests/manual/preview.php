<?php
/**
 * Isolated preview regression checks: lando wp eval-file
 * web/app/plugins/scheduled-content-changes/tests/manual/preview.php
 *
 * Run only on a development site with Edit Ahead active.
 *
 * @package EditAhead
 */

namespace RobMigchels\EditAhead;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	return;
}

$edit_ahead_original_user = get_current_user_id();
$edit_ahead_posts         = array();
$edit_ahead_user          = 0;
$edit_ahead_checks        = 0;
$edit_ahead_assert        = static function ( bool $condition, string $message ) use ( &$edit_ahead_checks ): void {
	if ( ! $condition ) {
		throw new \RuntimeException( esc_html( $message ) );
	}
	++$edit_ahead_checks;
};
$edit_ahead_request       = static function ( string $method, string $route, array $data = array(), bool $preview = false ): \WP_REST_Response {
	$request = new \WP_REST_Request( $method, $route );
	$request->set_body_params( $data );
	if ( $preview ) {
		$request->set_header( 'X-Edit-Ahead-Preview', '1' );
	}
	return rest_do_request( $request );
};

try {
	$edit_ahead_admin = get_users(
		array(
			'role'   => 'administrator',
			'number' => 1,
		)
	)[0];
	wp_set_current_user( $edit_ahead_admin->ID );
	$edit_ahead_user = wp_insert_user(
		array(
			'user_login' => 'edit-ahead-test-' . wp_generate_uuid4(),
			'user_pass'  => wp_generate_password(),
			'role'       => 'editor',
		)
	);
	$edit_ahead_assert( ! is_wp_error( $edit_ahead_user ), 'Test user creation failed.' );

	foreach ( array( 'post', 'page' ) as $edit_ahead_type ) {
		$edit_ahead_id      = wp_insert_post(
			array(
				'post_type'    => $edit_ahead_type,
				'post_status'  => 'publish',
				'post_title'   => 'Edit Ahead isolated preview test',
				'post_content' => 'Live content',
				'post_author'  => $edit_ahead_admin->ID,
			),
			true
		);
		$edit_ahead_posts[] = $edit_ahead_id;
		$edit_ahead_route   = '/wp/v2/' . ( 'page' === $edit_ahead_type ? 'pages' : 'posts' ) . '/' . $edit_ahead_id . '/autosaves';
		$edit_ahead_cleanup = '/scheduled-content-changes/v1/posts/' . $edit_ahead_id . '/preview';
		$edit_ahead_before  = get_post( $edit_ahead_id )->to_array();

		$edit_ahead_response = $edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Concept preview' ), true );
		$edit_ahead_assert( ! $edit_ahead_response->is_error(), 'Concept preview failed.' );
		$edit_ahead_revision = wp_get_post_autosave( $edit_ahead_id, $edit_ahead_admin->ID );
		$edit_ahead_assert( 'Concept preview' === $edit_ahead_revision->post_content, 'Preview content is incorrect.' );
		$edit_ahead_assert( (bool) get_post_meta( $edit_ahead_revision->ID, Preview::META, true ), 'Preview revision was not tagged.' );
		$edit_ahead_assert( ! get_post_meta( $edit_ahead_id, Preview::META, true ), 'Preview marker leaked onto the parent.' );
		$edit_ahead_assert( get_post( $edit_ahead_id )->to_array() === $edit_ahead_before, 'Preview changed the live post.' );
		$edit_ahead_assert( ! Changes::get( $edit_ahead_id ), 'Preview saved a pending version.' );

		$edit_ahead_settings = array( 'autosave' => array( 'editLink' => admin_url( 'revision.php?revision=' . $edit_ahead_revision->ID ) ) );
		$edit_ahead_context  = new \WP_Block_Editor_Context( array( 'post' => get_post( $edit_ahead_id ) ) );
		$edit_ahead_assert( ! isset( Preview::settings( $edit_ahead_settings, $edit_ahead_context )['autosave'] ), 'Preview appears as recoverable work.' );

		wp_set_current_user( $edit_ahead_user );
		$edit_ahead_assert( 204 === $edit_ahead_request( 'DELETE', $edit_ahead_cleanup )->get_status(), 'Other editor cleanup failed.' );
		$edit_ahead_assert( (bool) get_post( $edit_ahead_revision->ID ), 'Cleanup deleted another user\'s preview.' );
		wp_set_current_user( 0 );
		$edit_ahead_assert( $edit_ahead_request( 'DELETE', $edit_ahead_cleanup )->is_error(), 'Anonymous cleanup was allowed.' );
		wp_set_current_user( $edit_ahead_admin->ID );
		$edit_ahead_prevent_delete = static fn () => false;
		add_filter( 'pre_delete_post', $edit_ahead_prevent_delete );
		$edit_ahead_assert( 500 === $edit_ahead_request( 'DELETE', $edit_ahead_cleanup )->get_status(), 'Cleanup failure was not reported.' );
		remove_filter( 'pre_delete_post', $edit_ahead_prevent_delete );
		$edit_ahead_assert( (bool) get_post( $edit_ahead_revision->ID ), 'Failed cleanup lost the preview.' );
		$edit_ahead_assert( 204 === $edit_ahead_request( 'DELETE', $edit_ahead_cleanup )->get_status(), 'Owner cleanup failed.' );
		$edit_ahead_assert( ! get_post( $edit_ahead_revision->ID ), 'Temporary revision survived cleanup.' );

		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Genuine autosave' ) );
		$edit_ahead_revision = wp_get_post_autosave( $edit_ahead_id, $edit_ahead_admin->ID );
		$edit_ahead_assert( ! get_post_meta( $edit_ahead_revision->ID, Preview::META, true ), 'Ordinary autosave was tagged.' );
		$edit_ahead_request( 'DELETE', $edit_ahead_cleanup );
		$edit_ahead_assert( (bool) get_post( $edit_ahead_revision->ID ), 'Cleanup deleted a genuine autosave.' );
		$edit_ahead_settings['autosave']['editLink'] = admin_url( 'revision.php?revision=' . $edit_ahead_revision->ID );
		$edit_ahead_assert( isset( Preview::settings( $edit_ahead_settings, $edit_ahead_context )['autosave'] ), 'Genuine recovery notice was hidden.' );
		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Genuine autosave' ), true );
		$edit_ahead_assert( ! get_post_meta( $edit_ahead_revision->ID, Preview::META, true ), 'Identical preview reclassified genuine recovery data.' );

		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Second concept preview' ), true );
		$edit_ahead_revision = wp_get_post_autosave( $edit_ahead_id, $edit_ahead_admin->ID );
		wp_update_post(
			array(
				'ID'           => $edit_ahead_revision->ID,
				'post_content' => 'Changed by another integration',
			)
		);
		$edit_ahead_request( 'DELETE', $edit_ahead_cleanup );
		$edit_ahead_assert( (bool) get_post( $edit_ahead_revision->ID ), 'Cleanup deleted a modified revision.' );

		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Third concept preview' ), true );
		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Ordinary work after preview' ) );
		$edit_ahead_revision = wp_get_post_autosave( $edit_ahead_id, $edit_ahead_admin->ID );
		$edit_ahead_assert( 'Ordinary work after preview' === $edit_ahead_revision->post_content && ! get_post_meta( $edit_ahead_revision->ID, Preview::META, true ), 'Ordinary autosave did not replace preview safely.' );

		$edit_ahead_schedule = $edit_ahead_request(
			'POST',
			'/scheduled-content-changes/v1/posts/' . $edit_ahead_id,
			array(
				'action'  => 'schedule',
				'version' => '',
				'changes' => array( 'content' => 'Scheduled content' ),
				'base'    => array( 'content' => 'Live content' ),
				'date'    => wp_date( 'Y-m-d\TH:i', time() + 7200 ),
			)
		);
		$edit_ahead_assert( ! $edit_ahead_schedule->is_error(), 'Schedule fixture failed.' );
		$edit_ahead_pending = Changes::get( $edit_ahead_id );
		$edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Unsaved scheduled preview' ), true );
		$edit_ahead_assert( Changes::get( $edit_ahead_id ) === $edit_ahead_pending, 'Preview modified the pending version or schedule.' );
		$edit_ahead_assert( (bool) wp_next_scheduled( Changes::HOOK, array( $edit_ahead_id, $edit_ahead_pending['version'] ) ), 'Preview removed the scheduled event.' );

		require_once ABSPATH . 'wp-admin/includes/post.php';
		wp_set_current_user( $edit_ahead_user );
		wp_set_post_lock( $edit_ahead_id );
		wp_set_current_user( $edit_ahead_admin->ID );
		$edit_ahead_assert( 409 === $edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Locked preview' ), true )->get_status(), 'Another editor\'s lock was ignored.' );
		delete_post_meta( $edit_ahead_id, '_edit_lock' );
		wp_update_post(
			array(
				'ID'          => $edit_ahead_id,
				'post_status' => 'draft',
			)
		);
		$edit_ahead_assert( $edit_ahead_request( 'POST', $edit_ahead_route, array( 'content' => 'Unsafe draft preview' ), true )->is_error(), 'Concept preview accepted an unpublished parent.' );
		$edit_ahead_assert( 'Live content' === get_post( $edit_ahead_id )->post_content, 'Rejected preview modified the parent.' );
	}
} finally {
	wp_set_current_user( $edit_ahead_admin->ID ?? $edit_ahead_original_user );
	foreach ( $edit_ahead_posts as $edit_ahead_id ) {
		wp_delete_post( $edit_ahead_id, true );
	}
	if ( is_int( $edit_ahead_user ) && $edit_ahead_user ) {
		require_once ABSPATH . 'wp-admin/includes/user.php';
		wp_delete_user( $edit_ahead_user );
	}
	wp_set_current_user( $edit_ahead_original_user );
}

\WP_CLI::success( sprintf( '%d preview checks passed; fixtures removed.', $edit_ahead_checks ) );
