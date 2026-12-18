var fs = require('fs'),
	path = require('path'),
	TU = require('../lib/testUtils');

var TIMEOUT_COMPILE = 20000;
var TIMEOUT_PREP = 30000;

// lib/ and vendor/ have android and ios subfolders, and lib/ an iphone one too (ALOY-1122).
// Its assets/ios is a plain folder, since assets use the platform's Titanium folder, iphone.
var APP = 'testing/ALOY-1122';

function resourcesPath(file) {
	return path.join(TU.paths.harness, 'Resources', file);
}

function read(file) {
	return fs.readFileSync(resourcesPath(file), 'utf8');
}

function exists(file) {
	return fs.existsSync(resourcesPath(file));
}

function compile(platform) {
	TU.asyncExecTest('alloy compile ' + TU.paths.harness + ' --config platform=' + platform, {
		test: function() {
			if (this.output.error) {
				console.error(this.output.stderr);
				console.log(this.output.stdout);
			}
			expect(this.output.error).toBeFalsy();
		},
		timeout: TIMEOUT_COMPILE
	});
}

describe('platform-specific lib and vendor folders', function() {
	it('preparing test app', function() {
		TU.asyncExecTest('jake app:setup dir=' + APP + ' quiet=1', { timeout: TIMEOUT_PREP });
	});

	describe('[android]', function() {
		it('compiles without critical error', function() {
			compile('android');
		});

		it('copies lib/android and vendor/android', function() {
			expect(read('android/util.js')).toContain('android');
			expect(read('android/vendorutil.js')).toContain('android');
		});

		it('does not copy lib/ios, vendor/ios or lib/iphone', function() {
			expect(exists('android/ios/util.js')).toBe(false);
			expect(exists('android/ios/vendorutil.js')).toBe(false);
			expect(exists('android/iphone/util.js')).toBe(false);
		});
	});

	describe('[ios]', function() {
		it('compiles without critical error', function() {
			compile('ios');
		});

		it('copies lib/ios and vendor/ios', function() {
			expect(read('iphone/util.js')).not.toContain('error');
			expect(read('iphone/vendorutil.js')).toContain('ios');
			expect(exists('iphone/ios/util.js')).toBe(false);
			expect(exists('iphone/ios/vendorutil.js')).toBe(false);
		});

		it('does not copy lib/android, vendor/android or lib/iphone', function() {
			expect(exists('iphone/android/util.js')).toBe(false);
			expect(exists('iphone/android/vendorutil.js')).toBe(false);
			expect(exists('iphone/iphone/util.js')).toBe(false);
		});
	});
});
