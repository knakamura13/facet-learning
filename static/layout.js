// Marks the layout class on <html> before first paint and on every resize or rotation, so
// prerendered pages never paint the phone layout first on a desktop or landscape screen.
// Desktop from 1024 wide; below that, wider than tall is a landscape phone.
// Dialogs are bottom sheets in portrait and centered elsewhere. Views are full screen in
// portrait and a right drawer elsewhere. layout.test.ts runs this file.
(function () {
	var root = document.documentElement;
	function mark() {
		var width = window.innerWidth;
		var layout = width >= 1024 ? 'desktop' : width > window.innerHeight ? 'landscape' : 'portrait';
		root.dataset.layout = layout;
		root.dataset.dialog = layout === 'portrait' ? 'sheet' : 'centered';
		root.dataset.view = layout === 'portrait' ? 'fullscreen' : 'drawer';
	}
	mark();
	window.addEventListener('resize', mark);
})();
