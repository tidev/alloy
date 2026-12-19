var fs = require('fs'),
	path = require('path'),
	vm = require('vm'),
	CONST = require('../../Alloy/common/constants');

var LIB = path.join(__dirname, '..', '..', 'Alloy', 'lib', 'alloy');

// Loads fresh copies of the runtime modules, with the given Backbone version.
function load(version, db) {
	var files = {
		'/alloy/underscore': 'underscore.js',
		'/alloy/backbone': 'backbone/' + version + '/backbone.js',
		'/alloy/binding': 'binding.js',
		'/alloy/sync/sql': 'sync/sql.js'
	};
	var titanium = {
		API: { info: function() {}, warn: function() {} },
		Database: { open: function() { return db; } }
	};
	var cache = {};

	function requireModule(name) {
		if (!cache[name]) {
			var file = path.join(LIB, files[name]);
			var module = cache[name] = { exports: {} };
			vm.runInThisContext('(function(module, exports, require, Ti) {' + fs.readFileSync(file, 'utf8') + '\n})', file)
				.call(module.exports, module, module.exports, requireModule, titanium);
		}
		return cache[name].exports;
	}

	var Backbone = requireModule('/alloy/backbone');
	expect(Backbone.VERSION).toBe(version);
	return { Backbone: Backbone, binding: requireModule('/alloy/binding'), sql: requireModule('/alloy/sync/sql') };
}

function models(from, to) {
	var list = [];
	for (var i = from; i <= to; i++) { list.push({ id: i, name: 'n' + i }); }
	return list;
}

CONST.SUPPORTED_BACKBONE_VERSIONS.forEach(function(version) {
	describe('data binding with Backbone ' + version, function() {
		var collection, draws;

		function names() { return collection.map(function(m) { return m.get('name'); }).join(); }

		beforeEach(function() {
			var lib = load(version);
			lib.binding.install(lib.Backbone);
			collection = new lib.Backbone.Collection();
			draws = [];
			// the same steps as in the generated code
			function handler(e) {
				if (e && e.fromAdapter || lib.binding.skip(collection, handler, arguments)) { return; }
				draws.push(names());
			}
			collection.on(version === '0.9.2' ? CONST.COLLECTION_BINDING_EVENTS_092 : CONST.COLLECTION_BINDING_EVENTS, handler);
		});

		it('draws once when many models are added', function() {
			collection.add(models(1, 50));
			expect(draws).toEqual([names()]);
			collection.add(models(51, 100));
			expect(draws.length).toBe(2);
			expect(draws[1]).toBe(names());
			expect(collection.length).toBe(100);
		});

		it('shows the new content before an add listener of the app runs', function() {
			var seen = [];
			collection.on('add', function() { seen.push(draws[draws.length - 1]); });
			collection.add(models(1, 3));
			expect(seen).toEqual(['n1,n2,n3', 'n1,n2,n3', 'n1,n2,n3']);
		});

		it('draws at once when one model changes or is removed', function() {
			collection.add(models(1, 3));
			draws = [];
			collection.at(0).set({ name: 'x' });
			expect(draws).toEqual(['x,n2,n3']);
			collection.on('remove', function() { expect(draws.length).toBe(2); });
			collection.remove(collection.at(0));
			expect(draws).toEqual(['x,n2,n3', 'n2,n3']);
		});

		it('draws once when many models are removed', function() {
			collection.add(models(1, 10));
			draws = [];
			collection.remove(collection.models.slice(0, 5));
			expect(draws).toEqual(['n6,n7,n8,n9,n10']);
		});

		it('draws the result when an add listener changes the models', function() {
			collection.on('add', function(m) { m.set({ name: m.get('name') + '!' }); });
			collection.add(models(1, 5));
			expect(draws.length).toBe(2);
			expect(draws[1]).toBe('n1!,n2!,n3!,n4!,n5!');
		});

		it('draws the result when an add listener adds or removes a model', function() {
			collection.on('add', function(m) {
				if (m.id === 1) { collection.add({ id: 9, name: 'n9' }); }
				if (m.id === 2) { collection.remove(collection.get(1)); }
			});
			collection.add(models(1, 3));
			expect(draws[draws.length - 1]).toBe(names());
			expect(names()).toBe('n2,n3,n9');
		});

		it('draws for reset(), sort() and silent changes as before', function() {
			collection.reset(models(1, 5));
			expect(draws.length).toBe(1);
			collection.add({ id: 6, name: 'n6' }, { silent: true });
			expect(draws.length).toBe(1);
			collection.comparator = function(m) { return -m.id; };
			collection.sort();
			expect(draws[1]).toBe('n6,n5,n4,n3,n2,n1');
			expect(draws.length).toBe(2);
		});

		it('keeps working after a listener throws', function() {
			var fail = function() { throw new Error('listener'); };
			collection.on('add', fail);
			expect(function() { collection.add(models(1, 2)); }).toThrow();
			collection.off('add', fail);
			draws = [];
			collection.add({ id: 3, name: 'n3' });
			expect(draws).toEqual(['n1,n2,n3']);
		});

		if (version !== '0.9.2') {
			it('draws once when set() adds, changes and removes models', function() {
				collection.set(models(1, 10));
				expect(draws.length).toBe(1);
				var next = models(5, 15);
				next[0].name = 'changed';
				next[1].name = 'changed';
				draws = [];
				collection.set(next);
				expect(draws).toEqual([names()]);
				expect(collection.length).toBe(11);
			});

			it('draws once when set() only changes models', function() {
				collection.set(models(1, 3));
				draws = [];
				collection.set([{ id: 1, name: 'a' }, { id: 2, name: 'b' }, { id: 3, name: 'c' }]);
				expect(draws).toEqual(['a,b,c']);
			});

			it('draws when set() only reorders models', function() {
				collection.set(models(1, 3));
				draws = [];
				collection.set(collection.models.slice().reverse());
				expect(draws).toEqual(['n3,n2,n1']);
			});
		}
	});

	describe('sql fetch() with Backbone ' + version, function() {
		var rows, queries, Model, Collection;

		// Answers the queries of the adapter from the rows array.
		var db = {
			execute: function(sql, params) {
				queries.push({ sql: sql, params: params });
				var found = rows, index = 0, match = /WHERE id = (\S+)$/.exec(sql);
				if (match) {
					var id = match[1] === '?' ? params[0] : Number(match[1]);
					found = rows.filter(function(row) { return row.id === id; });
				} else if (/COUNT/.test(sql)) {
					found = rows.length === 1 ? rows : [];
				}
				return {
					fieldCount: 2,
					fieldName: function(i) { return ['id', 'name'][i]; },
					field: function(i) { return found[index][['id', 'name'][i]]; },
					isValidRow: function() { return index < found.length; },
					next: function() { index++; },
					close: function() {}
				};
			}
		};

		beforeEach(function() {
			var lib = load(version, db);
			var config = { columns: {}, adapter: { collection_name: 't', db_name: 'db' } };
			queries = [];
			rows = models(1, 5);
			Model = lib.Backbone.Model.extend({ config: config, sync: lib.sql.sync });
			Collection = lib.Backbone.Collection.extend({ config: config, model: Model, sync: lib.sql.sync });
		});

		it('reads only the row of a model that has an id', function() {
			var model = new Model({ id: 3 });
			model.fetch();
			expect(model.attributes).toEqual({ id: 3, name: 'n3' });
			queries.forEach(function(q) { expect(q.sql).toBe('SELECT * FROM t WHERE id = 3'); });
		});

		it('binds a string id as a parameter', function() {
			var id = 'a"b\'c';
			rows.push({ id: id, name: 'quoted' });
			var model = new Model({ id: id });
			model.fetch();
			expect(model.get('name')).toBe('quoted');
			model = new Model();
			model.fetch({ id: id });
			expect(model.get('name')).toBe('quoted');
		});

		it('falls back to the only row of a table', function() {
			rows = [{ id: 8, name: 'new user' }];
			var model = new Model({ id: 7 });
			model.fetch();
			expect(model.attributes).toEqual({ id: 8, name: 'new user' });
		});

		it('leaves the model alone when its row is gone', function() {
			var model = new Model({ id: 7 });
			model.fetch();
			expect(model.attributes).toEqual({ id: 7 });
		});

		it('still reads all rows for a collection, and prefers a query', function() {
			var collection = new Collection();
			collection.fetch();
			expect(queries.pop().sql).toBe('SELECT * FROM t');
			expect(collection.length).toBe(5);
			new Model({ id: 1 }).fetch({ query: 'SELECT * FROM t LIMIT 1' });
			expect(queries.pop().sql).toBe('SELECT * FROM t LIMIT 1');
		});
	});
});
