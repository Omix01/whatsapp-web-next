(function () {
    'use strict';

    var root = document.documentElement;
    var CONFIG = window.__TOUR_CONFIG__ || {
        width: 640,
        height: 360,
        fps: 10,
        duration: 12000,
        chapters: 6,
    };
    var DATA = window.__TOUR_DATA__ || {
        capabilities: 0,
        projects: 0,
        grid: [],
    };
    var chapterCount = CONFIG.chapters;
    var chapterMs = CONFIG.duration / chapterCount;
    var params = new URLSearchParams(window.location.search);
    var reducedMotion = Boolean(
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    var embed = params.get('embed') === '1';

    var stage = document.getElementById('stage');
    var matrix = document.getElementById('matrix');
    var statMapped = document.getElementById('stat-mapped');
    var statGaps = document.getElementById('stat-gaps');
    var toggleBtn = document.getElementById('toggle');
    var stepNow = document.getElementById('step-now');
    var viewport = document.getElementById('viewport');
    var statusEl = document.getElementById('tour-status');
    var pipeSweep = document.getElementById('pipe-sweep');
    var chapterEls = Array.prototype.slice.call(
        document.querySelectorAll('.chapter'),
    );
    var chips = Array.prototype.slice.call(
        document.querySelectorAll('[data-goto]'),
    );
    var segs = Array.prototype.slice.call(
        document.querySelectorAll('#progress .seg i'),
    );
    var pipeNodes = Array.prototype.slice.call(
        document.querySelectorAll('.pipe-node'),
    );
    var lifeSteps = Array.prototype.slice.call(
        document.querySelectorAll('.life-step'),
    );

    var reveals = [];
    var activeChapter = -1;
    var time = reducedMotion ? chapterMs * 0.92 : 0;
    var playing = !reducedMotion;
    var lastTick = 0;
    var captureMode = params.get('capture') === '1';

    function clamp(value) {
        return Math.max(0, Math.min(1, value));
    }

    function buildMatrix() {
        var grid = Array.isArray(DATA.grid) ? DATA.grid : [];
        var capabilities =
            Number(DATA.capabilities) || (grid[0] ? grid[0].length : 0);
        var projects = Number(DATA.projects) || grid.length;
        var mapped = 0;

        if (!matrix) return;
        matrix.textContent = '';
        matrix.style.gridTemplateColumns =
            'repeat(' + Math.max(capabilities, 1) + ', 8px)';

        for (var p = 0; p < projects; p += 1) {
            for (var c = 0; c < capabilities; c += 1) {
                var row = typeof grid[c] === 'string' ? grid[c] : '';
                var on = row.charAt(p) === '#';
                if (on) mapped += 1;
                var cell = document.createElement('i');
                cell.className = on ? 'cell on' : 'cell off';
                var start = 0.05 + p * (0.42 / Math.max(projects, 1));
                cell.dataset.reveal =
                    start.toFixed(3) + ',' + (start + 0.12).toFixed(3);
                matrix.appendChild(cell);
            }
        }

        var gaps = capabilities * projects - mapped;
        if (statMapped) statMapped.textContent = String(mapped);
        if (statGaps) statGaps.textContent = String(gaps);
        matrix.setAttribute(
            'aria-label',
            'Matrix of ' +
                projects +
                ' projects by ' +
                capabilities +
                ' capabilities: ' +
                mapped +
                ' mapped cells and ' +
                gaps +
                ' unmapped gaps.',
        );
    }

    function collectReveals() {
        reveals = Array.prototype.slice
            .call(document.querySelectorAll('[data-reveal]'))
            .map(function (el) {
                var parts = String(el.dataset.reveal || '')
                    .split(',')
                    .map(Number);
                var chapterEl = el.closest('.chapter');
                return {
                    el: el,
                    start: parts[0] || 0,
                    end: parts[1] || 0.2,
                    chapter: chapterEl ? Number(chapterEl.dataset.chapter) : -1,
                };
            });
    }

    function setTheme(theme) {
        root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
    }

    function broadcast() {
        if (window.parent === window || captureMode) return;
        window.parent.postMessage(
            {
                type: 'wwn-tour-state',
                chapter: activeChapter,
                playing: playing,
                duration: CONFIG.duration,
                chapters: chapterCount,
            },
            '*',
        );
    }

    function syncTransport() {
        if (toggleBtn) {
            toggleBtn.textContent = playing ? 'Pause' : 'Play';
            toggleBtn.setAttribute(
                'aria-label',
                playing ? 'Pause tour' : 'Play tour',
            );
        }
        if (statusEl) {
            statusEl.textContent = playing
                ? Math.round(CONFIG.duration / 1000) + 's loop'
                : 'Paused';
        }
        broadcast();
    }

    function syncChrome() {
        if (stepNow) {
            stepNow.textContent = String(activeChapter + 1).padStart(2, '0');
        }
        chips.forEach(function (chip, index) {
            var on = index === activeChapter;
            chip.classList.toggle('is-active', on);
            if (on) chip.setAttribute('aria-current', 'step');
            else chip.removeAttribute('aria-current');
        });
        chapterEls.forEach(function (el, index) {
            el.setAttribute(
                'aria-hidden',
                index === activeChapter ? 'false' : 'true',
            );
        });
        broadcast();
    }

    function render(t) {
        var duration = CONFIG.duration;
        var wrapped = ((t % duration) + duration) % duration;
        var chapter = Math.min(
            chapterCount - 1,
            Math.floor(wrapped / chapterMs),
        );
        var local = wrapped - chapter * chapterMs;
        var u = local / chapterMs;

        if (chapter !== activeChapter) {
            activeChapter = chapter;
            syncChrome();
        }

        var enter = Math.min(1, local / 120);
        chapterEls.forEach(function (el, index) {
            var on = index === chapter;
            el.style.visibility = on ? 'visible' : 'hidden';
            el.style.opacity = on ? '1' : '0';
            el.style.transform = on
                ? enter >= 1
                    ? 'none'
                    : 'translateY(' + ((1 - enter) * 5).toFixed(2) + 'px)'
                : 'none';
        });

        segs.forEach(function (seg, index) {
            var width = 0;
            if (index < chapter) width = 100;
            else if (index === chapter) width = u * 100;
            seg.style.width = width.toFixed(2) + '%';
        });

        reveals.forEach(function (item) {
            if (item.chapter !== chapter) return;
            var span = item.end - item.start || 0.001;
            var p = clamp((u - item.start) / span);
            var eased = 1 - Math.pow(1 - p, 3);
            item.el.style.opacity = eased.toFixed(3);
            item.el.style.transform =
                p >= 1
                    ? 'none'
                    : 'translate3d(0,' +
                      ((1 - eased) * 9).toFixed(2) +
                      'px,0) scale(' +
                      (0.98 + 0.02 * eased).toFixed(3) +
                      ')';
        });

        var litSteps = clamp((u - 0.36) / 0.36) * lifeSteps.length;
        lifeSteps.forEach(function (node, index) {
            node.classList.toggle('is-lit', litSteps >= index + 0.6);
        });

        var sweep = clamp((u - 0.08) / 0.56);
        if (pipeSweep) {
            pipeSweep.style.left = (6 + sweep * 88).toFixed(2) + '%';
        }
        pipeNodes.forEach(function (node, index) {
            node.classList.toggle('is-lit', sweep * 5.3 >= index + 0.3);
        });
    }

    function fit() {
        if (captureMode) {
            stage.style.transform = 'none';
            return;
        }
        var width = viewport ? viewport.clientWidth : CONFIG.width;
        var scale = (width || CONFIG.width) / CONFIG.width;
        stage.style.transform = 'scale(' + scale.toFixed(4) + ')';
    }

    function setPlaying(next) {
        playing = Boolean(next);
        lastTick = 0;
        syncTransport();
    }

    function gotoChapter(index) {
        if (index < 0 || index >= chapterCount) return;
        time = index * chapterMs + (playing ? 0 : chapterMs * 0.92);
        lastTick = 0;
        render(time);
    }

    function enterCapture() {
        captureMode = true;
        playing = false;
        root.classList.add('is-capture');
        fit();
        render(time);
    }

    function tick(now) {
        if (captureMode) return;
        if (playing) {
            if (lastTick) {
                time = (time + (now - lastTick)) % CONFIG.duration;
            }
            lastTick = now;
            render(time);
        } else {
            lastTick = 0;
        }
        window.requestAnimationFrame(tick);
    }

    if (embed) root.classList.add('is-embed');

    buildMatrix();
    collectReveals();

    var initialTheme = params.get('theme');
    var systemDark = Boolean(
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches,
    );
    setTheme(
        initialTheme === 'dark' || initialTheme === 'light'
            ? initialTheme
            : systemDark
              ? 'dark'
              : 'light',
    );

    chips.forEach(function (chip, index) {
        chip.addEventListener('click', function () {
            gotoChapter(index);
        });
    });
    if (toggleBtn) {
        toggleBtn.addEventListener('click', function () {
            setPlaying(!playing);
        });
    }
    window.addEventListener('message', function (event) {
        var msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'wwn-tour-theme') {
            setTheme(msg.theme === 'dark' ? 'dark' : 'light');
        } else if (msg.type === 'wwn-tour-goto') {
            var index = Number(msg.index);
            if (Number.isInteger(index)) gotoChapter(index);
        } else if (msg.type === 'wwn-tour-sync') {
            syncTransport();
        } else if (msg.type === 'wwn-tour-toggle') {
            setPlaying(!playing);
        }
    });
    window.addEventListener('resize', fit);
    if (typeof ResizeObserver === 'function' && viewport) {
        new ResizeObserver(fit).observe(viewport);
    }

    if (captureMode) {
        root.classList.add('is-capture');
    }
    fit();
    render(time);
    syncTransport();
    broadcast();

    if (!captureMode) {
        window.requestAnimationFrame(tick);
    }

    window.__tour = {
        config: CONFIG,
        capture: enterCapture,
        seek: function (ms) {
            var value = Number(ms);
            if (!Number.isFinite(value)) return;
            time =
                ((value % CONFIG.duration) + CONFIG.duration) % CONFIG.duration;
            render(time);
        },
        setTheme: setTheme,
        play: function () {
            setPlaying(true);
        },
        pause: function () {
            setPlaying(false);
        },
        goto: gotoChapter,
    };
})();
