// Batches the redraws of data-bound views.
//
// Backbone fires one event per model when a collection changes in bulk, and a bound view
// rebuilds all of its rows for each event it handles. This module limits that to one
// rebuild for each add(), set() or remove() call. Everything stays synchronous: the view
// is up to date when the call returns, and so before the success callback of a fetch().
var _ = require('/alloy/underscore')._;

var METHODS = ['add', 'set', 'remove'];

function wrap(proto, method) {
	var original = proto[method];

	proto[method] = function(models) {
		var batch = this.__alloyBatch;
		var isOutermost = !batch;

		if (isOutermost) {
			batch = this.__alloyBatch = {
				// handlers that still have to redraw
				pending: [],
				// handlers that already show the final content
				drawn: [],
				// removing one model fires one event, so there is nothing to wait for
				isSingleRemove: method === 'remove' && (!_.isArray(models) || models.length < 2)
			};
		} else {
			// the nested call changes the content again
			batch.drawn = [];
			batch.isSingleRemove = false;
		}

		try {
			return original.apply(this, arguments);
		} finally {
			if (isOutermost) {
				this.__alloyBatch = null;
				_.each(batch.pending, function(handler) { handler(); });
			}
		}
	};
}

// Wraps the methods of Backbone.Collection that can fire many events in one call.
exports.install = function(Backbone) {
	var proto = Backbone.Collection.prototype;
	if (proto.__alloyBatching) { return; }
	proto.__alloyBatching = true;
	_.each(METHODS, function(method) {
		// Backbone 0.9.2 has no Collection.set()
		if (_.isFunction(proto[method])) { wrap(proto, method); }
	});
};

// Generated binding handlers call this first, and return without a redraw if it is true.
//
// collection   The bound collection.
// handler      The generated binding handler.
// args         The arguments of the handler, as passed by Backbone.
exports.skip = function(collection, handler, args) {
	var batch = collection && collection.__alloyBatch;

	// not in a bulk change, or called directly as a dataFunction
	if (!batch || !args.length) { return false; }

	var isCollectionEvent = args[0] === collection || args[1] === collection;

	// the content did not change since this handler drew it
	if (isCollectionEvent && _.contains(batch.drawn, handler)) { return true; }

	// Backbone fires "add", "sort" and "reset" when the collection has its final content.
	// "change" and "remove" can fire while it is still being updated.
	var isFinal = isCollectionEvent && (args[0] === collection || batch.isSingleRemove ||
		_.contains(collection.models, args[0]));

	if (!isFinal) {
		if (!_.contains(batch.pending, handler)) { batch.pending.push(handler); }
		return true;
	}

	batch.drawn.push(handler);
	batch.pending = _.without(batch.pending, handler);
	return false;
};
