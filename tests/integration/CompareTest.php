<?php
/**
 * Comparison endpoint regression tests.
 *
 * @package EditAhead
 */

namespace RobMigchels\EditAhead;

/** Tests read-only comparisons of pending changes. */
class CompareTest extends \WP_UnitTestCase {
	/** Tests live values, escaping, stale versions, and access. */
	public function test_comparison_is_read_only_and_uses_current_live_values(): void {
		$user = self::factory()->user->create( array( 'role' => 'administrator' ) );
		wp_set_current_user( $user );
		do_action( 'rest_api_init' );

		foreach ( array( 'post', 'page' ) as $type ) {
			$id      = self::factory()->post->create(
				array(
					'post_type'    => $type,
					'post_status'  => 'publish',
					'post_title'   => 'Current title',
					'post_content' => 'Current content',
				)
			);
			$pending = array(
				'version'      => wp_generate_uuid4(),
				'changes'      => array(
					'title'         => 'Draft title',
					'content'       => '<script>alert(1)</script>',
					'slug'          => 'draft-slug',
					'missing.field' => 'value',
				),
				'base'         => array(
					'title'   => 'Old title',
					'content' => 'Old content',
					'slug'    => 'old-slug',
				),
				'scheduled_at' => time() + HOUR_IN_SECONDS,
				'user_id'      => $user,
				'issue'        => '',
			);
			update_post_meta( $id, Changes::META, $pending );
			$before  = get_post( $id )->to_array();
			$route   = '/scheduled-content-changes/v1/posts/' . $id . '/compare';
			$request = new \WP_REST_Request( 'GET', $route );
			$request->set_param( 'version', $pending['version'] );
			$response = rest_do_request( $request );
			$this->assertSame( 200, $response->get_status() );
			$data = $response->get_data();
			$this->assertStringContainsString( 'Current', $data['diffs']->title );
			$this->assertStringContainsString( 'Draft', $data['diffs']->title );
			$this->assertStringNotContainsString( '<script>', $data['diffs']->content );
			$this->assertContains( 'Slug', $data['other'] );
			$this->assertContains( 'missing.field', $data['unavailable'] );
			$this->assertSame( $pending, Changes::get( $id ) );
			$this->assertSame( $before, get_post( $id )->to_array() );
			$request->set_param( 'version', wp_generate_uuid4() );
			$this->assertSame( 409, rest_do_request( $request )->get_status() );
			wp_set_current_user( 0 );
			$this->assertTrue( rest_do_request( $request )->is_error() );
			wp_set_current_user( $user );
		}
	}
}
