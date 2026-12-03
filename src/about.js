'use strict';

// The About window has no preload: the main process formats both lines and
// passes them in the query string, and this only puts them on the page.
const params = new URLSearchParams(window.location.search);
document.getElementById('version').textContent = params.get('version') || '';
document.getElementById('built').textContent = params.get('built') || '';
