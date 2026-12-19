var fs = require('fs'),
	path = require('path'),
	vm = require('vm'),
	_ = require('lodash'),
	platforms = require('../../platforms/index'),
	TU = require('../lib/testUtils');

var TIMEOUT_COMPILE = 20000;
var TIMEOUT_PREP = 30000;
var APP = 'testing/shared-global-styles';

function compile(args, test) {
	TU.asyncExecTest('alloy compile ' + TU.paths.harness + ' --config platform=' + args, {
		test: function() {
			expect(this.output.error).toBeFalsy();
			test && test();
		},
		timeout: TIMEOUT_COMPILE
	});
}

['android', 'ios'].forEach(function(platform) {
	describe('shared global styles [' + platform + ']', function() {
		var root = path.join(TU.paths.harness, 'Resources', platforms[platform].titaniumFolder);
		var appTss = path.join(TU.paths.harness, 'app', 'styles', 'app.tss');

		function read(name) {
			return fs.readFileSync(path.join(root, 'alloy', name + '.js'), 'utf8');
		}

		// Loads generated style modules the way the app does: each module once.
		function createLoader(globals) {
			var cache = {};
			var sandbox = vm.createContext({
				Alloy: { Globals: globals },
				Ti: { UI: { FILL: 'fill' } },
				WPATH: function(s) { return 'app:' + s; }
			});
			return function load(name) {
				if (!cache[name]) {
					var module = cache[name] = { exports: {} };
					vm.runInContext('(function(module, require) {' + read(name) + '\n})', sandbox)(module, function(id) {
						return load(id.replace(/^\/alloy\//, ''));
					});
				}
				return cache[name].exports;
			};
		}

		// Merges the matching styles in their order, as Alloy.createStyle() does.
		function merge(styles, key) {
			return JSON.parse(JSON.stringify(_.merge.apply(_, [{}].concat(_.map(_.filter(styles, function(s) {
				return s.key === key && !s.queries;
			}), 'style')))));
		}

		it('preparing test app', function() {
			TU.asyncExecTest('jake app:setup dir=' + APP + ' quiet=1', { timeout: TIMEOUT_PREP });
		});

		it('compiles without critical error', function() {
			compile(platform);
		});

		it('writes a global style only once', function() {
			expect(read('globalStyles')).toContain('Alloy.Globals.color');
			['styles/index', 'styles/plain', 'widgets/com.test.logo/styles/widget'].forEach(function(name) {
				expect(read(name)).not.toContain('Alloy.Globals.color');
			});
		});

		it('keeps the order of global, theme, platform and component styles', function() {
			var load = createLoader({ color: 'red' });
			expect(merge(load('styles/plain'), 'big')).toEqual({
				width: 'fill', top: platform === 'ios' ? 1 : 2, bottom: platform, backgroundColor: 'blue'
			});
			expect(merge(load('styles/index'), 'big')).toEqual({
				width: 'fill', top: platform === 'ios' ? 1 : 2, bottom: platform, backgroundColor: 'blue', height: 10
			});
			expect(merge(load('styles/index'), 'Label')).toEqual({ color: 'green', font: { fontSize: 12 } });
			expect(_.filter(load('styles/index'), 'queries').length).toBe(1);
		});

		it('evaluates expressions when a module loads, in its own copy', function() {
			var globals = { color: 'red' };
			var load = createLoader(globals);
			var plain = load('styles/plain');
			globals.color = 'yellow';
			var widget = load('widgets/com.test.logo/styles/widget');
			expect(merge(plain, 'Label').color).toBe('red');
			expect(merge(widget, 'Label').color).toBe('yellow');
			_.find(plain, { key: 'Label' }).style.font.fontSize = 99;
			expect(merge(widget, 'Label').font.fontSize).toBe(12);
		});

		it('resolves WPATH() in the widget that uses the style', function() {
			var load = createLoader({});
			expect(merge(load('widgets/com.test.logo/styles/widget'), 'logo')).toEqual({ image: '/com.test.logo/logo.png', width: 20 });
			expect(merge(load('styles/plain'), 'logo')).toEqual({ image: 'app:logo.png' });
		});

		it('keeps skipped components valid when a single file is compiled', function() {
			var before = read('globalStyles');
			fs.writeFileSync(appTss, '"View": { top: 7 }\n' + fs.readFileSync(appTss, 'utf8'));
			compile(platform + ',file=app/views/index.xml', function() {
				var load = createLoader({ color: 'red' });
				expect(read('globalStyles')).toBe(before);
				expect(merge(load('styles/index'), 'View')).toEqual({ top: 7 });
				expect(merge(load('styles/index'), 'Label').font).toEqual({ fontSize: 12 });
				expect(merge(load('styles/plain'), 'Label')).toEqual({ color: 'red', font: { fontSize: 12 } });
			});
		});

		it('shares the changed styles after the next full compile', function() {
			compile(platform, function() {
				var load = createLoader({ color: 'red' });
				['index', 'plain'].forEach(function(name) {
					expect(read('styles/' + name)).not.toContain('"View"');
					expect(merge(load('styles/' + name), 'View')).toEqual({ top: 7 });
				});
			});
		});
	});
});
