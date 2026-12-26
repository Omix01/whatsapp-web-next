'use strict';

// Some tests run page-side helpers in-process and emulate a browser `window`
// and `location`. Mocha snapshots global names when its runner starts, so
// declare these intentional browser globals up front. `--check-leaks` then
// flags any other global accidentally created by sources or tests.
for (const name of ['window', 'location']) {
    if (!(name in global)) global[name] = undefined;
}
