const { expect } = require('chai');

const {
    Watchdog,
    STAGE,
    DEFAULT_OPTIONS,
    computeBackoff,
    createPageProbe,
    isHealthy,
    resolveOptions,
} = require('../../src/util/Watchdog');

function healthySnapshot(overrides = {}) {
    return {
        page: true,
        wpp: true,
        wwebjs: true,
        ready: true,
        authenticated: true,
        mainLoaded: true,
        online: true,
        version: '2.3000.1017054665',
        url: 'https://web.whatsapp.com/',
        ...overrides,
    };
}

function setup(overrides = {}) {
    const calls = [];
    const emitted = [];
    let snapshot = healthySnapshot();
    let queueBusy = false;
    let now = 0;
    const client = {
        logoutCalls: 0,
        resetStateCalls: 0,
        resetState() {
            this.resetStateCalls += 1;
            calls.push('resetState');
        },
        logout() {
            this.logoutCalls += 1;
            calls.push('logout');
        },
    };
    const watchdog = new Watchdog({
        client,
        queue: {
            get activeCount() {
                return queueBusy ? 1 : 0;
            },
        },
        probe: async () => {
            calls.push('probe');
            if (snapshot instanceof Error) throw snapshot;
            return typeof snapshot === 'function' ? snapshot() : snapshot;
        },
        reloadPage: async () => {
            calls.push('reloadPage');
        },
        cleanupServiceWorker: async () => {
            calls.push('cleanupServiceWorker');
        },
        recycle: async (reason) => {
            calls.push(`recycle:${reason}`);
        },
        bumpGeneration: () => {
            calls.push('bumpGeneration');
        },
        emit: (type, ...args) => {
            emitted.push({ type, args });
        },
        now: () => now,
        random: () => 0.5,
        ...overrides,
    });
    return {
        watchdog,
        client,
        calls,
        emitted,
        setSnapshot(next) {
            snapshot = next;
        },
        setBusy(busy) {
            queueBusy = busy;
        },
        setNow(value) {
            now = value;
        },
        getNow() {
            return now;
        },
        count(name) {
            return calls.filter((entry) => entry === name).length;
        },
    };
}

describe('core Watchdog', function () {
    it('uses documented defaults and resolves overrides', function () {
        expect(DEFAULT_OPTIONS).to.deep.equal({
            enabled: true,
            intervalMs: 30000,
            healthTimeoutMs: 5000,
            failureThreshold: 3,
            maxFailures: 9,
            backoffMs: 1000,
            maxBackoffMs: 300000,
            jitter: 0.2,
            idleRecycleMs: 0,
            serviceWorkerCleanup: true,
        });
        const resolved = resolveOptions({
            enabled: false,
            failureThreshold: 4,
            jitter: 5,
            intervalMs: -1,
        });
        expect(resolved.enabled).to.equal(false);
        expect(resolved.failureThreshold).to.equal(4);
        expect(resolved.jitter).to.equal(1);
        expect(resolved.intervalMs).to.equal(30000);
    });

    it('does not trigger recovery on two failures and soft-recovers once on the third', async function () {
        const context = setup();
        context.setSnapshot(new Error('probe failed'));

        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.client.resetStateCalls).to.equal(0);
        expect(context.watchdog.consecutiveFailures).to.equal(2);
        expect(context.watchdog.lastStage).to.equal(STAGE.NONE);

        await context.watchdog.checkNow();
        expect(context.client.resetStateCalls).to.equal(1);
        expect(context.watchdog.lastStage).to.equal(STAGE.SOFT);

        await context.watchdog.checkNow();
        expect(context.client.resetStateCalls).to.equal(1);
        expect(context.watchdog.consecutiveFailures).to.equal(4);
    });

    it('does not attempt soft recovery while the action queue is busy', async function () {
        const context = setup();
        context.setSnapshot(new Error('probe failed'));
        context.setBusy(true);

        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.client.resetStateCalls).to.equal(0);
        expect(context.watchdog.consecutiveFailures).to.equal(3);
        expect(context.watchdog.lastStage).to.equal(STAGE.NONE);

        context.setBusy(false);
        const result = await context.watchdog.checkNow();
        expect(context.client.resetStateCalls).to.equal(1);
        expect(result.action).to.equal('reset-state');
    });

    it('resets the failure counter only after two consecutive healthy checks', async function () {
        const context = setup();
        context.setSnapshot(new Error('probe failed'));
        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.watchdog.consecutiveFailures).to.equal(3);

        context.setSnapshot(healthySnapshot());
        await context.watchdog.checkNow();
        expect(context.watchdog.consecutiveFailures).to.equal(3);
        await context.watchdog.checkNow();
        expect(context.watchdog.consecutiveFailures).to.equal(0);
        expect(context.watchdog.lastStage).to.equal(STAGE.NONE);
    });

    it('doubles and caps backoff with zero jitter and stays within jitter bounds', function () {
        const baseOptions = {
            backoffMs: 1000,
            maxBackoffMs: 5000,
            jitter: 0.2,
        };
        const zeroJitter = () => 0.5;
        expect(computeBackoff(1, baseOptions, zeroJitter)).to.equal(1000);
        expect(computeBackoff(2, baseOptions, zeroJitter)).to.equal(2000);
        expect(computeBackoff(3, baseOptions, zeroJitter)).to.equal(4000);
        expect(computeBackoff(4, baseOptions, zeroJitter)).to.equal(5000);
        expect(computeBackoff(10, baseOptions, zeroJitter)).to.equal(5000);

        expect(computeBackoff(1, baseOptions, () => 0)).to.equal(800);
        expect(computeBackoff(1, baseOptions, () => 1)).to.equal(1200);
        expect(computeBackoff(4, baseOptions, () => 1)).to.equal(5000);

        const context = setup({
            backoffMs: 100,
            maxBackoffMs: 250,
            jitter: 0,
        });
        expect(context.watchdog.backoff(1)).to.equal(100);
        expect(context.watchdog.backoff(2)).to.equal(200);
        expect(context.watchdog.backoff(3)).to.equal(250);
    });

    it('follows the full failure ladder and emits WATCHDOG_EXHAUSTED without logout', async function () {
        const context = setup({
            page: { isClosed: () => false },
        });
        context.setSnapshot(new Error('probe failed'));

        for (let i = 0; i < 3; i += 1) await context.watchdog.checkNow();
        expect(context.count('resetState')).to.equal(1);

        for (let i = 0; i < 2; i += 1) await context.watchdog.checkNow();
        expect(context.count('reloadPage')).to.equal(1);
        expect(context.watchdog.lastStage).to.equal(STAGE.RELOAD);

        // Failure 6 is still waiting for the next ladder rung.
        await context.watchdog.checkNow();
        expect(context.count('reloadPage')).to.equal(1);
        expect(context.watchdog.lastStage).to.equal(STAGE.RELOAD);

        // Failure 7: mainLoaded is not false, so SW cleanup is skipped and
        // the ladder advances toward recycle.
        await context.watchdog.checkNow();
        expect(context.count('cleanupServiceWorker')).to.equal(0);
        expect(context.watchdog.lastStage).to.equal(STAGE.SERVICE_WORKER);

        // Failure 8 does not repeat a stage action.
        await context.watchdog.checkNow();
        expect(context.count('recycle:max-failures')).to.equal(0);
        expect(context.watchdog.lastStage).to.equal(STAGE.SERVICE_WORKER);

        // Failure 9 recycles once.
        await context.watchdog.checkNow();
        expect(context.count('recycle:max-failures')).to.equal(1);
        expect(context.watchdog.lastStage).to.equal(STAGE.RECYCLE);

        // Failure 10 exhausts the ladder and emits disconnected.
        await context.watchdog.checkNow();
        expect(context.watchdog.isExhausted).to.equal(true);
        expect(context.watchdog.lastStage).to.equal(STAGE.EXHAUSTED);
        expect(context.emitted).to.deep.equal([
            { type: 'disconnected', args: ['WATCHDOG_EXHAUSTED'] },
        ]);

        // Further checks are ignored and logout was never called.
        const skipped = await context.watchdog.checkNow();
        expect(skipped).to.deep.equal({ skipped: true, reason: 'inactive' });
        expect(context.client.logoutCalls).to.equal(0);
        expect(context.calls).to.not.include('logout');
    });

    it('cleans the service worker then reloads after three mainLoaded=false checks', async function () {
        const context = setup();
        context.setSnapshot(healthySnapshot({ mainLoaded: false }));

        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.count('cleanupServiceWorker')).to.equal(0);
        expect(context.count('reloadPage')).to.equal(0);

        const result = await context.watchdog.checkNow();
        expect(result.stallTriggered).to.equal(true);
        expect(context.count('cleanupServiceWorker')).to.equal(1);
        expect(context.count('reloadPage')).to.equal(1);
        expect(context.calls.indexOf('cleanupServiceWorker')).to.be.lessThan(
            context.calls.indexOf('reloadPage'),
        );
        expect(context.count('resetState')).to.equal(0);
        expect(context.client.resetStateCalls).to.equal(0);

        const order = context.calls.filter(
            (entry) =>
                entry === 'cleanupServiceWorker' ||
                entry === 'reloadPage' ||
                entry === 'bumpGeneration',
        );
        expect(order).to.deep.equal([
            'cleanupServiceWorker',
            'reloadPage',
            'bumpGeneration',
        ]);

        // A healthy mainLoaded=true check re-arms the stall detector, and the
        // next three false checks trigger cleanup again.
        context.setSnapshot(healthySnapshot({ mainLoaded: true }));
        await context.watchdog.checkNow();
        context.setSnapshot(healthySnapshot({ mainLoaded: false }));
        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.count('cleanupServiceWorker')).to.equal(2);
        expect(context.count('reloadPage')).to.equal(2);
    });

    it('recycles a closed page instead of calling resetState', async function () {
        const closedPage = { isClosed: () => true };
        const context = setup({ page: closedPage });

        await context.watchdog.checkNow();
        await context.watchdog.checkNow();
        expect(context.count('recycle:page-closed')).to.equal(0);
        expect(context.count('probe')).to.equal(0);

        await context.watchdog.checkNow();
        expect(context.count('recycle:page-closed')).to.equal(1);
        expect(context.client.resetStateCalls).to.equal(0);
        expect(context.count('reloadPage')).to.equal(0);

        await context.watchdog.checkNow();
        expect(context.count('recycle:page-closed')).to.equal(1);
    });

    it('ignores a stale generation callback after destroy', async function () {
        let release;
        const pending = new Promise((resolve) => {
            release = resolve;
        });
        const context = setup({
            probe: () => pending,
        });

        const check = context.watchdog.checkNow();
        context.watchdog.destroy();
        expect(context.watchdog.isDestroyed).to.equal(true);
        expect(context.watchdog.generation).to.equal(1);

        release(healthySnapshot());
        const result = await check;
        expect(result).to.deep.equal({
            skipped: true,
            reason: 'stale-generation',
        });
        expect(context.count('resetState')).to.equal(0);
        expect(context.count('recycle:idle')).to.equal(0);
        expect(context.emitted).to.have.length(0);
    });

    it('stop clears the timer and prevents scheduled checks from running', async function () {
        const scheduled = [];
        const cleared = [];
        const timers = [];
        const context = setup({
            setTimeout: (callback, delay) => {
                const timer = {
                    callback,
                    delay,
                    unrefCalled: false,
                    unref() {
                        this.unrefCalled = true;
                    },
                };
                timers.push(timer);
                scheduled.push({ callback, delay, timer });
                return timer;
            },
            clearTimeout: (timer) => {
                cleared.push(timer);
            },
        });

        expect(context.watchdog.start()).to.equal(true);
        expect(context.watchdog.start()).to.equal(false);
        expect(scheduled).to.have.length(1);
        expect(scheduled[0].delay).to.equal(30000);
        expect(scheduled[0].timer.unrefCalled).to.equal(true);

        expect(context.watchdog.stop()).to.equal(true);
        expect(cleared).to.include(scheduled[0].timer);
        expect(context.watchdog.isRunning).to.equal(false);

        scheduled[0].callback();
        await Promise.resolve();
        expect(context.count('probe')).to.equal(0);
        expect(context.watchdog.start()).to.equal(true);
    });

    it('idleRecycleMs triggers exactly one recycle and resets lastActivity', async function () {
        const context = setup({
            idleRecycleMs: 1000,
        });

        expect(context.watchdog.lastActivity).to.equal(0);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(0);

        context.setNow(999);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(0);

        context.setNow(1000);
        const result = await context.watchdog.checkNow();
        expect(result.idleRecycled).to.equal(true);
        expect(context.count('recycle:idle')).to.equal(1);
        expect(context.watchdog.lastActivity).to.equal(1000);

        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(1);

        context.setBusy(true);
        context.setNow(5000);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(1);

        context.setBusy(false);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(2);
        expect(context.watchdog.lastActivity).to.equal(5000);

        context.watchdog.touch();
        expect(context.watchdog.lastActivity).to.equal(5000);
    });

    it('does not idle-recycle while failures are pending or guard denies it', async function () {
        let allowIdle = false;
        const context = setup({
            idleRecycleMs: 100,
            canIdleRecycle: () => allowIdle,
        });
        context.setNow(500);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(0);

        allowIdle = true;
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(1);

        context.setSnapshot(new Error('probe failed'));
        context.setNow(2000);
        await context.watchdog.checkNow();
        expect(context.count('recycle:idle')).to.equal(1);
    });

    it('tracks probe errors and supports wwebjs-only snapshots', async function () {
        const context = setup();
        context.setSnapshot({
            page: true,
            wpp: false,
            wwebjs: true,
            ready: true,
            authenticated: null,
            mainLoaded: null,
            online: null,
            url: 'https://web.whatsapp.com/',
        });
        const result = await context.watchdog.checkNow();
        expect(result.healthy).to.equal(true);

        expect(isHealthy(healthySnapshot())).to.equal(true);
        expect(isHealthy(healthySnapshot({ ready: false }))).to.equal(false);
        expect(isHealthy(healthySnapshot({ authenticated: false }))).to.equal(
            false,
        );
        expect(isHealthy({ page: true, wpp: false, wwebjs: false })).to.equal(
            false,
        );
        expect(isHealthy(null)).to.equal(false);

        context.setSnapshot(new Error('probe threw'));
        const failed = await context.watchdog.checkNow();
        expect(failed.healthy).to.equal(false);
        expect(context.watchdog.lastError).to.be.instanceOf(Error);
        expect(context.watchdog.lastError.message).to.equal('probe threw');
    });

    it('times out slow probes and records a failure', async function () {
        const timers = [];
        const context = setup({
            healthTimeoutMs: 25,
            setTimeout: (callback) => {
                const timer = {
                    callback,
                    unref() {},
                };
                timers.push(timer);
                return timer;
            },
            clearTimeout: () => {},
            probe: () => new Promise(() => {}),
        });

        const check = context.watchdog.checkNow();
        await Promise.resolve();
        expect(timers).to.have.length(1);
        timers[0].callback();
        const result = await check;
        expect(result.healthy).to.equal(false);
        expect(context.watchdog.lastError.code).to.equal(
            'WATCHDOG_HEALTH_TIMEOUT',
        );
        expect(context.watchdog.consecutiveFailures).to.equal(1);
    });

    it('builds a page probe returning booleans and shapes only', async function () {
        let evaluated;
        const page = {
            async evaluate(fn) {
                const hadWindow = Object.prototype.hasOwnProperty.call(
                    global,
                    'window',
                );
                const hadLocation = Object.prototype.hasOwnProperty.call(
                    global,
                    'location',
                );
                const previousWindow = global.window;
                const previousLocation = global.location;
                global.window = {
                    WPP: {
                        isReady: true,
                        conn: {
                            isAuthenticated: () => true,
                            isMainLoaded: () => true,
                            isOnline: () => false,
                        },
                    },
                    WWebJS: {},
                    Debug: { VERSION: '2.3000.1017054665' },
                };
                global.location = {
                    origin: 'https://web.whatsapp.com',
                    pathname: '/',
                    search: '?secret=1',
                    hash: '#frag',
                };
                try {
                    evaluated = await fn();
                } finally {
                    if (hadWindow) global.window = previousWindow;
                    else delete global.window;
                    if (hadLocation) global.location = previousLocation;
                    else delete global.location;
                }
                return evaluated;
            },
        };
        const probe = createPageProbe(page);
        const snapshot = await probe();

        expect(snapshot).to.deep.equal({
            page: true,
            wpp: true,
            wwebjs: true,
            ready: true,
            authenticated: true,
            mainLoaded: true,
            online: false,
            version: '2.3000.1017054665',
            url: 'https://web.whatsapp.com/',
        });
        expect(snapshot).to.not.have.property('search');
        expect(snapshot).to.not.have.property('hash');
        expect(() => createPageProbe({})).to.throw(TypeError);
    });

    it('starts and schedules the next check with backoff after failures', async function () {
        const scheduled = [];
        const cleared = [];
        const context = setup({
            intervalMs: 5000,
            healthTimeoutMs: 0,
            backoffMs: 100,
            maxBackoffMs: 400,
            jitter: 0,
            setTimeout: (callback, delay) => {
                const timer = {
                    callback,
                    delay,
                    unref() {},
                };
                scheduled.push(timer);
                return timer;
            },
            clearTimeout: (timer) => {
                cleared.push(timer);
            },
        });

        expect(context.watchdog.start()).to.equal(true);
        expect(scheduled).to.have.length(1);
        expect(scheduled[0].delay).to.equal(5000);

        // A failing tick schedules the next check with doubled backoff.
        context.setSnapshot(new Error('probe failed'));
        await context.watchdog._tick();
        expect(scheduled).to.have.length(2);
        expect(scheduled[1].delay).to.equal(100);
        expect(context.watchdog.isRunning).to.equal(true);

        // One healthy tick is not enough to reset failures; the second
        // consecutive healthy tick returns to the normal interval.
        context.setSnapshot(healthySnapshot());
        await context.watchdog._tick();
        expect(scheduled[scheduled.length - 1].delay).to.equal(100);
        await context.watchdog._tick();
        expect(scheduled[scheduled.length - 1].delay).to.equal(5000);

        context.watchdog.stop();
        expect(cleared).to.include(scheduled[scheduled.length - 1]);
        expect(context.watchdog.isRunning).to.equal(false);

        // Disabled watchdogs never start.
        const disabled = setup({ enabled: false });
        expect(disabled.watchdog.start()).to.equal(false);
    });

    it('uses lifecycle.recycle by default and never calls logout on closed page exhaustion', async function () {
        const recycled = [];
        const lifecycle = {
            recycle: async (reason) => {
                recycled.push(reason);
                return 'ok';
            },
        };
        const page = { isClosed: () => true, reload: async () => {} };
        const client = {
            resetState: () => {},
            logout: () => {
                throw new Error('logout must never be called');
            },
        };
        const emitted = [];
        const watchdog = new Watchdog({
            client,
            page,
            lifecycle,
            emit: (type, code) => emitted.push([type, code]),
        });

        for (let i = 0; i < 9; i += 1) await watchdog.checkNow();
        expect(recycled).to.deep.equal(['page-closed']);
        expect(watchdog.lastStage).to.equal(STAGE.RECYCLE);

        await watchdog.checkNow();
        expect(watchdog.isExhausted).to.equal(true);
        expect(emitted).to.deep.equal([['disconnected', 'WATCHDOG_EXHAUSTED']]);
    });
});
