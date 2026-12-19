// The styles of app.tss, shared by all runtime style modules. Each one is a function, so
// every module gets its own copy, with the values that expressions have at that time.
var styles = [<%= STYLES %>];

// Creates the styles of one module. A part is a style or a range of shared styles: [first, count]
module.exports = function(parts) {
	var result = [];
	for (var i = 0; i < parts.length; i++) {
		var part = parts[i];
		if (Array.isArray(part)) {
			for (var j = 0; j < part[1]; j++) {
				result.push(styles[part[0] + j]());
			}
		} else {
			result.push(part);
		}
	}
	return result;
};
