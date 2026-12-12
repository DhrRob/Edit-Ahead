<?php
/** Bootstrap the WordPress test suite. */
$tests_dir = getenv( 'WP_TESTS_DIR' ) ?: dirname( __DIR__ ) . '/vendor/wp-phpunit/wp-phpunit';
if ( ! file_exists( $tests_dir . '/includes/functions.php' ) ) {
	fwrite( STDERR, "WordPress test suite not found. Set WP_TESTS_DIR to its directory.\n" );
	exit( 1 );
}
define( 'WP_TESTS_PHPUNIT_POLYFILLS_PATH', dirname( __DIR__ ) . '/vendor/yoast/phpunit-polyfills' );
$config = getenv( 'WP_TESTS_CONFIG_FILE_PATH' ) ?: __DIR__ . '/wp-tests-config.php';
if ( $config ) {
	define( 'WP_TESTS_CONFIG_FILE_PATH', $config );
}
require_once $tests_dir . '/includes/functions.php';
tests_add_filter( 'muplugins_loaded', static function () {
	require dirname( __DIR__ ) . '/scheduled-content-changes.php';
} );
require $tests_dir . '/includes/bootstrap.php';
