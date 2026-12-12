/** Run tests in the local Lando PHP service, or use an explicitly configured environment. */
const { spawnSync } = require( 'node:child_process' );
const fs = require( 'node:fs' );
const path = require( 'node:path' );

const pluginRoot = path.resolve( __dirname, '..' );
let projectRoot = pluginRoot;
while ( ! fs.existsSync( path.join( projectRoot, '.lando.yml' ) ) ) {
	const parent = path.dirname( projectRoot );
	if ( parent === projectRoot ) {
		projectRoot = null;
		break;
	}
	projectRoot = parent;
}

let command = 'composer';
let args = [ 'test' ];
let cwd = pluginRoot;
if ( ! process.env.WP_TESTS_CORE_DIR && ! process.env.WP_TESTS_DB_NAME && ! process.env.WP_TESTS_CONFIG_FILE_PATH && projectRoot ) {
	const containerPlugin = '/app/' + path.relative( projectRoot, pluginRoot ).split( path.sep ).join( '/' );
	const quote = ( value ) => "'" + value.replace( /'/g, "'\\''" ) + "'";
	command = 'lando';
	args = [ 'ssh', '-s', 'appserver', '-c',
		'env WP_TESTS_CORE_DIR=/app/web/wp WP_TESTS_DB_NAME=edit_ahead_test WP_TESTS_DB_HOST=database WP_TESTS_DB_USER=wordpress WP_TESTS_DB_PASSWORD=wordpress ' +
		quote( containerPlugin + '/vendor/bin/phpunit' ) + ' -c ' + quote( containerPlugin + '/phpunit.xml.dist' ) ];
	cwd = projectRoot;
}
const result = spawnSync( command, args, { cwd, stdio: 'inherit' } );
if ( result.error ) {
	console.error( 'Could not start the test runner:', result.error.message );
}
process.exit( result.status ?? 1 );
