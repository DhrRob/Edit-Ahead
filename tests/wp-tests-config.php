<?php
/** Configuration for a dedicated WordPress test database. */
$test_core = getenv( 'WP_TESTS_CORE_DIR' );
$test_db   = getenv( 'WP_TESTS_DB_NAME' );
if ( ! $test_core || ! $test_db ) {
	fwrite( STDERR, "Set WP_TESTS_CORE_DIR and WP_TESTS_DB_NAME for a dedicated test database.\n" );
	exit( 1 );
}
define( 'ABSPATH', rtrim( $test_core, '/' ) . '/' );
define( 'DB_NAME', $test_db );
define( 'DB_USER', getenv( 'WP_TESTS_DB_USER' ) ?: 'root' );
define( 'DB_PASSWORD', getenv( 'WP_TESTS_DB_PASSWORD' ) ?: '' );
define( 'DB_HOST', getenv( 'WP_TESTS_DB_HOST' ) ?: 'localhost' );
define( 'DB_CHARSET', 'utf8mb4' );
define( 'DB_COLLATE', '' );
define( 'WP_TESTS_DOMAIN', 'example.org' );
define( 'WP_TESTS_EMAIL', 'admin@example.org' );
define( 'WP_TESTS_TITLE', 'Edit Ahead Tests' );
define( 'WP_PHP_BINARY', PHP_BINARY );
$table_prefix = 'wptests_';
