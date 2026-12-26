const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { expect } = require('chai');

const {
    SessionSnapshot,
    SessionSnapshotError,
    SNAPSHOT_DIR_MODE,
    DEFAULT_KEEP,
    isExcludedName,
    isRemoteAuthStrategy,
} = require('../../src/util/SessionSnapshot');

function makeTempRoot() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-snapshot-'));
}

function makeProfile(root, name = 'session') {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'Default', 'Service Worker', 'CacheStorage'), {
        recursive: true,
    });
    fs.mkdirSync(path.join(dir, 'Default', 'Service Worker', 'ScriptCache'), {
        recursive: true,
    });
    fs.mkdirSync(path.join(dir, 'Default', 'Service Worker', 'Database'), {
        recursive: true,
    });
    fs.mkdirSync(path.join(dir, 'Default', 'Cache'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'Default', 'Code Cache', 'js'), {
        recursive: true,
    });
    fs.mkdirSync(path.join(dir, 'GPUCache'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'Crashpad'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'IndexedDB'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'Local Storage', 'leveldb'), {
        recursive: true,
    });
    fs.writeFileSync(
        path.join(dir, 'Local State'),
        JSON.stringify({ os_crypt: { encrypted_key: 'synthetic-key' } }),
    );
    fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), '{"v":1}');
    fs.writeFileSync(path.join(dir, 'Default', 'Cache', 'data_0'), 'cached');
    fs.writeFileSync(
        path.join(dir, 'Default', 'Code Cache', 'js', 'a.js'),
        'js',
    );
    fs.writeFileSync(path.join(dir, 'GPUCache', 'data_1'), 'gpu');
    fs.writeFileSync(path.join(dir, 'Crashpad', 'dump.dmp'), 'dump');
    fs.writeFileSync(
        path.join(dir, 'Default', 'Service Worker', 'CacheStorage', 'sw'),
        'sw-cache',
    );
    fs.writeFileSync(
        path.join(dir, 'Default', 'Service Worker', 'ScriptCache', 's'),
        'sw-script',
    );
    fs.writeFileSync(
        path.join(dir, 'Default', 'Service Worker', 'Database', 'db'),
        'sw-db',
    );
    fs.writeFileSync(path.join(dir, 'SingletonLock'), 'lock');
    fs.writeFileSync(path.join(dir, 'SingletonCookie'), 'cookie');
    fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), '9222');
    fs.writeFileSync(path.join(dir, 'IndexedDB', 'session.leveldb'), 'idb');
    fs.writeFileSync(
        path.join(dir, 'Local Storage', 'leveldb', '000001.log'),
        'ls',
    );
    return dir;
}

function makeClock(start = 1766750000000, step = 1000) {
    let current = start;
    return {
        now: () => {
            const value = current;
            current += step;
            return value;
        },
    };
}

function wrapFs(overrides = {}) {
    const wrapper = Object.create(fsp);
    Object.assign(wrapper, overrides);
    return wrapper;
}

async function waitUntil(predicate, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (!predicate()) {
        if (Date.now() > deadline) {
            throw new Error('waitUntil timed out');
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

describe('core SessionSnapshot', function () {
    let tempRoots = [];

    beforeEach(function () {
        tempRoots = [];
    });

    afterEach(function () {
        for (const root of tempRoots) {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    function createRoot() {
        const root = makeTempRoot();
        tempRoots.push(root);
        return root;
    }

    function createSnapshot(options = {}) {
        const root = createRoot();
        const userDataDir = options.userDataDir || makeProfile(root);
        const snapshotDir = options.snapshotDir || path.join(root, 'snapshots');
        const clock = options.clock || makeClock();
        const instance = new SessionSnapshot({
            userDataDir,
            snapshotDir,
            now: clock.now,
            ...options.extra,
        });
        return { root, userDataDir, snapshotDir, clock, instance };
    }

    it('validates arguments and defaults', function () {
        expect(() => new SessionSnapshot()).to.throw(TypeError);
        expect(() => new SessionSnapshot({ userDataDir: '' })).to.throw(
            TypeError,
        );
        expect(() => new SessionSnapshot({ userDataDir: 42 })).to.throw(
            TypeError,
        );
        const root = createRoot();
        const userDataDir = makeProfile(root);
        const instance = new SessionSnapshot({ userDataDir });
        expect(instance.keep).to.equal(DEFAULT_KEEP);
        expect(instance.snapshotDir).to.equal(
            path.join(root, 'session-snapshots'),
        );
        expect(instance.isEnabled).to.equal(true);
        expect(instance.disabledReason).to.equal(null);
        expect(isExcludedName('GPUCache')).to.equal(true);
        expect(isExcludedName('.tmp-123')).to.equal(true);
        expect(isExcludedName('Default')).to.equal(false);
    });

    it('copies required session data and excludes caches and lock files', async function () {
        const { instance, snapshotDir } = createSnapshot();
        const result = await instance.snapshot();
        expect(result.created).to.equal(true);
        expect(result.name).to.match(/^snap-/);

        const snap = path.join(snapshotDir, result.name);
        expect(fs.existsSync(path.join(snap, 'Default'))).to.equal(true);
        expect(fs.existsSync(path.join(snap, 'IndexedDB'))).to.equal(true);
        expect(fs.existsSync(path.join(snap, 'Local Storage'))).to.equal(true);
        expect(fs.existsSync(path.join(snap, 'Local State'))).to.equal(true);
        expect(
            fs.existsSync(path.join(snap, 'Default', 'Preferences')),
        ).to.equal(true);
        expect(
            fs.existsSync(
                path.join(snap, 'Default', 'Service Worker', 'Database', 'db'),
            ),
        ).to.equal(true);
        expect(
            fs.readFileSync(
                path.join(snap, 'IndexedDB', 'session.leveldb'),
                'utf8',
            ),
        ).to.equal('idb');

        for (const excluded of [
            path.join('Default', 'Cache'),
            path.join('Default', 'Code Cache'),
            'GPUCache',
            'Crashpad',
            path.join('Default', 'Service Worker', 'CacheStorage'),
            path.join('Default', 'Service Worker', 'ScriptCache'),
            'SingletonLock',
            'SingletonCookie',
            'DevToolsActivePort',
        ]) {
            expect(
                fs.existsSync(path.join(snap, excluded)),
                `${excluded} must be excluded`,
            ).to.equal(false);
        }
        const entries = fs.readdirSync(snapshotDir);
        expect(entries).to.deep.equal([result.name]);
    });

    it('rotates snapshots and keeps exactly `keep` most recent', async function () {
        const { instance, userDataDir, snapshotDir } = createSnapshot({
            extra: { keep: 2 },
        });
        const created = [];
        for (let i = 1; i <= 4; i += 1) {
            fs.writeFileSync(
                path.join(userDataDir, 'Default', 'Preferences'),
                JSON.stringify({ v: i }),
            );
            created.push(await instance.snapshot());
        }
        expect(created[0].removed).to.deep.equal([]);
        expect(created[1].removed).to.deep.equal([]);
        expect(created[2].removed).to.deep.equal([created[0].name]);
        expect(created[3].removed).to.deep.equal([created[1].name]);

        const listed = await instance.listSnapshots();
        expect(listed).to.deep.equal([created[3].name, created[2].name]);
        expect(fs.readdirSync(snapshotDir).sort()).to.deep.equal(
            [created[2].name, created[3].name].sort(),
        );
        expect(
            fs.readFileSync(
                path.join(
                    snapshotDir,
                    created[3].name,
                    'Default',
                    'Preferences',
                ),
                'utf8',
            ),
        ).to.equal(JSON.stringify({ v: 4 }));
    });

    it('restores the newest valid snapshot when Local State is corrupt and quarantines the corrupt directory', async function () {
        const { instance, userDataDir, snapshotDir } = createSnapshot();
        const first = await instance.snapshot();
        fs.writeFileSync(
            path.join(userDataDir, 'Default', 'Preferences'),
            '{"v":2}',
        );
        const second = await instance.snapshot();
        expect(first.name).to.not.equal(second.name);

        fs.writeFileSync(path.join(userDataDir, 'Local State'), '{not-json');
        fs.writeFileSync(
            path.join(userDataDir, 'Default', 'Preferences'),
            '{"v":"corrupt-live"}',
        );

        const result = await instance.restoreIfCorrupt();
        expect(result.restored).to.equal(true);
        expect(result.from).to.equal(second.name);
        expect(result.quarantinePath).to.be.a('string');
        expect(fs.existsSync(result.quarantinePath)).to.equal(true);
        expect(
            fs.readFileSync(
                path.join(result.quarantinePath, 'Local State'),
                'utf8',
            ),
        ).to.equal('{not-json');
        expect(
            fs.readFileSync(
                path.join(result.quarantinePath, 'Default', 'Preferences'),
                'utf8',
            ),
        ).to.equal('{"v":"corrupt-live"}');

        const restoredState = JSON.parse(
            fs.readFileSync(path.join(userDataDir, 'Local State'), 'utf8'),
        );
        expect(restoredState.os_crypt.encrypted_key).to.equal('synthetic-key');
        expect(
            fs.readFileSync(
                path.join(userDataDir, 'Default', 'Preferences'),
                'utf8',
            ),
        ).to.equal('{"v":2}');
        expect(fs.existsSync(path.join(userDataDir, 'IndexedDB'))).to.equal(
            true,
        );
        expect(fs.readdirSync(snapshotDir).sort()).to.deep.equal(
            [first.name, second.name].sort(),
        );

        const again = await instance.restoreIfCorrupt();
        expect(again).to.deep.equal({ restored: false, reason: 'healthy' });
    });

    it('skips invalid newer snapshots and restores the newest valid one', async function () {
        const { instance, userDataDir, snapshotDir } = createSnapshot();
        const older = await instance.snapshot();
        const newer = await instance.snapshot();
        fs.writeFileSync(
            path.join(snapshotDir, newer.name, 'Local State'),
            'corrupt-snapshot',
        );

        fs.writeFileSync(path.join(userDataDir, 'Local State'), '');
        const result = await instance.restoreIfCorrupt();
        expect(result.restored).to.equal(true);
        expect(result.from).to.equal(older.name);
        expect(fs.existsSync(result.quarantinePath)).to.equal(true);
        expect(
            JSON.parse(
                fs.readFileSync(path.join(userDataDir, 'Local State'), 'utf8'),
            ),
        ).to.be.an('object');
    });

    it('throws a typed error and leaves the directory untouched when no snapshot is valid', async function () {
        const { instance, userDataDir, snapshotDir } = createSnapshot();
        const first = await instance.snapshot();
        fs.writeFileSync(
            path.join(snapshotDir, first.name, 'Local State'),
            'corrupt-snapshot',
        );
        fs.writeFileSync(
            path.join(userDataDir, 'Local State'),
            'still-corrupt',
        );

        let error = null;
        try {
            await instance.restoreIfCorrupt();
        } catch (caught) {
            error = caught;
        }
        expect(error).to.be.instanceOf(SessionSnapshotError);
        expect(error.code).to.equal('SNAPSHOT_NO_VALID_BACKUP');
        expect(error.details).to.deep.equal({ corruptReason: 'invalid' });
        expect(
            fs.readFileSync(path.join(userDataDir, 'Local State'), 'utf8'),
        ).to.equal('still-corrupt');
        expect(fs.existsSync(snapshotDir)).to.equal(true);
        expect(
            fs.readFileSync(
                path.join(snapshotDir, first.name, 'Local State'),
                'utf8',
            ),
        ).to.equal('corrupt-snapshot');

        // Empty directories with no snapshots are a no-op.
        const emptyRoot = createRoot();
        const emptyDir = path.join(emptyRoot, 'empty');
        const emptyInstance = new SessionSnapshot({
            userDataDir: emptyDir,
            snapshotDir: path.join(emptyRoot, 'snapshots'),
            now: makeClock().now,
        });
        expect(await emptyInstance.restoreIfCorrupt()).to.deep.equal({
            restored: false,
            reason: 'empty',
        });
    });

    it('refuses to create a snapshot from a corrupt source and cleans staging', async function () {
        const { instance, userDataDir, snapshotDir } = createSnapshot();
        fs.writeFileSync(path.join(userDataDir, 'Local State'), '{broken');
        let error = null;
        try {
            await instance.snapshot();
        } catch (caught) {
            error = caught;
        }
        expect(error).to.be.instanceOf(SessionSnapshotError);
        expect(error.code).to.equal('SNAPSHOT_INVALID_SOURCE');
        expect(error.details).to.deep.equal({ reason: 'local-state-invalid' });
        expect(fs.existsSync(snapshotDir)).to.equal(true);
        expect(fs.readdirSync(snapshotDir)).to.deep.equal([]);

        const missingInstance = new SessionSnapshot({
            userDataDir: path.join(createRoot(), 'missing'),
            snapshotDir: path.join(createRoot(), 'unused'),
            now: makeClock().now,
        });
        let missingError = null;
        try {
            await missingInstance.snapshot();
        } catch (caught) {
            missingError = caught;
        }
        expect(missingError).to.be.instanceOf(SessionSnapshotError);
        expect(missingError.code).to.equal('SNAPSHOT_SOURCE_MISSING');
    });

    it('sets 0o700 on the snapshot directory on POSIX and never calls chmod on Windows', async function () {
        const posix = createSnapshot({
            extra: { platform: 'linux', fs: undefined },
        });
        const calls = [];
        const posixFs = wrapFs({
            mkdir: async (target, options) => {
                calls.push({ op: 'mkdir', target, options });
                return fsp.mkdir(target, options);
            },
            chmod: async (target, mode) => {
                calls.push({ op: 'chmod', target, mode });
                return fsp.chmod(target, mode);
            },
        });
        const posixInstance = new SessionSnapshot({
            userDataDir: posix.userDataDir,
            snapshotDir: posix.snapshotDir,
            platform: 'linux',
            fs: posixFs,
            now: posix.clock.now,
        });
        const created = await posixInstance.snapshot();
        expect(created.created).to.equal(true);
        expect(
            calls.some(
                (call) =>
                    call.op === 'mkdir' &&
                    call.target === posix.snapshotDir &&
                    call.options.mode === SNAPSHOT_DIR_MODE,
            ),
        ).to.equal(true);
        const chmodCalls = calls.filter((call) => call.op === 'chmod');
        expect(chmodCalls[0]).to.deep.equal({
            op: 'chmod',
            target: posix.snapshotDir,
            mode: SNAPSHOT_DIR_MODE,
        });
        expect(chmodCalls).to.have.length(2);
        expect(chmodCalls[1].mode).to.equal(SNAPSHOT_DIR_MODE);
        expect(
            chmodCalls[1].target.startsWith(
                posix.snapshotDir + path.sep + '.tmp-',
            ),
        ).to.equal(true);
        expect(fs.existsSync(created.path)).to.equal(true);

        const win = createSnapshot();
        const winCalls = [];
        const winFs = wrapFs({
            chmod: async (target, mode) => {
                winCalls.push({ target, mode });
                return fsp.chmod(target, mode);
            },
        });
        const winInstance = new SessionSnapshot({
            userDataDir: win.userDataDir,
            snapshotDir: win.snapshotDir,
            platform: 'win32',
            fs: winFs,
            now: win.clock.now,
        });
        expect((await winInstance.snapshot()).created).to.equal(true);
        expect(winCalls).to.deep.equal([]);
    });

    it('skips snapshots for RemoteAuth by default and allows explicit opt-in', async function () {
        class RemoteAuth {}
        class LocalAuth {}
        expect(isRemoteAuthStrategy(new RemoteAuth())).to.equal(true);
        expect(isRemoteAuthStrategy('RemoteAuth')).to.equal(true);
        expect(isRemoteAuthStrategy('remote')).to.equal(true);
        expect(isRemoteAuthStrategy(new LocalAuth())).to.equal(false);
        expect(isRemoteAuthStrategy(null)).to.equal(false);

        const remote = createSnapshot({
            extra: { authStrategy: new RemoteAuth() },
        });
        expect(remote.instance.isEnabled).to.equal(false);
        expect(remote.instance.disabledReason).to.equal('remote-auth');
        expect(await remote.instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'remote-auth',
        });
        expect(fs.existsSync(remote.snapshotDir)).to.equal(false);
        expect(await remote.instance.restoreIfCorrupt()).to.deep.equal({
            skipped: true,
            reason: 'remote-auth',
        });
        expect(remote.instance.start(1000)).to.equal(false);

        const optedIn = createSnapshot({
            extra: {
                authStrategy: new RemoteAuth(),
                allowWithRemoteAuth: true,
            },
        });
        const created = await optedIn.instance.snapshot();
        expect(created.created).to.equal(true);

        const local = createSnapshot({
            extra: { authStrategy: new LocalAuth() },
        });
        expect(local.instance.isEnabled).to.equal(true);
        expect((await local.instance.snapshot()).created).to.equal(true);
    });

    it('skips creation while the action queue is busy', async function () {
        const queue = { activeCount: 1 };
        const busy = createSnapshot({ extra: { queue, isBusy: undefined } });
        expect(await busy.instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'queue-busy',
        });
        expect(fs.existsSync(busy.snapshotDir)).to.equal(false);

        queue.activeCount = 0;
        expect((await busy.instance.snapshot()).created).to.equal(true);

        const flagBusy = createSnapshot({ extra: { queue: { busy: true } } });
        expect(await flagBusy.instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'queue-busy',
        });

        const fnBusy = createSnapshot({
            extra: { queue: { isBusy: () => true } },
        });
        expect(await fnBusy.instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'queue-busy',
        });

        const explicitBusy = createSnapshot({
            extra: { isBusy: () => true },
        });
        expect(await explicitBusy.instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'queue-busy',
        });
        expect(fs.existsSync(explicitBusy.snapshotDir)).to.equal(false);
    });

    it('shares one in-flight snapshot between concurrent calls', async function () {
        let release;
        const gate = new Promise((resolve) => {
            release = resolve;
        });
        let cpCalls = 0;
        let wrappedFs;
        const context = createSnapshot({ extra: { fs: undefined } });
        wrappedFs = wrapFs({
            cp: async (...args) => {
                cpCalls += 1;
                await gate;
                return fsp.cp(...args);
            },
        });
        const instance = new SessionSnapshot({
            userDataDir: context.userDataDir,
            snapshotDir: context.snapshotDir,
            fs: wrappedFs,
            now: context.clock.now,
        });

        const first = instance.snapshot();
        const second = instance.snapshot();
        expect(second).to.equal(first);
        release();
        const [firstResult, secondResult] = await Promise.all([first, second]);
        expect(firstResult).to.equal(secondResult);
        expect(firstResult.created).to.equal(true);
        expect(cpCalls).to.equal(1);
        expect((await instance.listSnapshots()).length).to.equal(1);
        expect((await instance.snapshot()).created).to.equal(true);
        expect(cpCalls).to.equal(2);
    });

    it('never deletes the corrupt directory when snapshot copy fails during restore', async function () {
        const context = createSnapshot();
        await context.instance.snapshot();
        fs.writeFileSync(
            path.join(context.userDataDir, 'Local State'),
            'corrupt-live',
        );
        const failingFs = wrapFs({
            cp: async () => {
                const error = new Error('simulated copy failure');
                error.code = 'EIO';
                throw error;
            },
        });
        const instance = new SessionSnapshot({
            userDataDir: context.userDataDir,
            snapshotDir: context.snapshotDir,
            fs: failingFs,
            now: context.clock.now,
        });

        let error = null;
        try {
            await instance.restoreIfCorrupt();
        } catch (caught) {
            error = caught;
        }
        expect(error).to.be.instanceOf(SessionSnapshotError);
        expect(error.code).to.equal('SNAPSHOT_RESTORE_FAILED');
        expect(
            fs.readFileSync(
                path.join(context.userDataDir, 'Local State'),
                'utf8',
            ),
        ).to.equal('corrupt-live');
        const entries = fs.readdirSync(context.root);
        expect(
            entries.filter((entry) => entry.includes('.restore-')),
        ).to.deep.equal([]);
        expect(
            entries.filter((entry) => entry.includes('.corrupt-')),
        ).to.deep.equal([]);
    });

    it('keeps corrupt data in quarantine when restoring it back also fails', async function () {
        const context = createSnapshot();
        await context.instance.snapshot();
        fs.writeFileSync(
            path.join(context.userDataDir, 'Local State'),
            'corrupt-live',
        );
        const failingFs = wrapFs({
            rename: async (from, to) => {
                if (to === context.userDataDir) {
                    const error = new Error('simulated rename failure');
                    error.code = 'EPERM';
                    throw error;
                }
                return fsp.rename(from, to);
            },
        });
        const instance = new SessionSnapshot({
            userDataDir: context.userDataDir,
            snapshotDir: context.snapshotDir,
            fs: failingFs,
            now: context.clock.now,
        });

        let error = null;
        try {
            await instance.restoreIfCorrupt();
        } catch (caught) {
            error = caught;
        }
        expect(error).to.be.instanceOf(SessionSnapshotError);
        expect(error.code).to.equal('SNAPSHOT_RESTORE_FAILED');
        expect(error.details.quarantinePath).to.be.a('string');
        expect(fs.existsSync(context.userDataDir)).to.equal(false);
        expect(
            fs.readFileSync(
                path.join(error.details.quarantinePath, 'Local State'),
                'utf8',
            ),
        ).to.equal('corrupt-live');
        const entries = fs.readdirSync(context.root);
        expect(
            entries.filter((entry) => entry.includes('.restore-')),
        ).to.deep.equal([]);
    });

    it('rejects a snapshot directory nested inside userDataDir', function () {
        const root = createRoot();
        const userDataDir = makeProfile(root);
        expect(
            () =>
                new SessionSnapshot({
                    userDataDir,
                    snapshotDir: path.join(userDataDir, 'session-snapshots'),
                }),
        ).to.throw(TypeError);
        expect(
            () =>
                new SessionSnapshot({
                    userDataDir,
                    snapshotDir: userDataDir,
                }),
        ).to.throw(TypeError);
        expect(
            () =>
                new SessionSnapshot({
                    userDataDir,
                    snapshotDir: path.join(root, 'session-snapshots'),
                }),
        ).to.not.throw();
    });

    it('schedules periodic snapshots with unref timers and stops cleanly', async function () {
        const timers = [];
        const cleared = [];
        const context = createSnapshot({ extra: { fs: undefined } });
        const instance = new SessionSnapshot({
            userDataDir: context.userDataDir,
            snapshotDir: context.snapshotDir,
            intervalMs: 1000,
            now: context.clock.now,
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
                return timer;
            },
            clearTimeout: (timer) => cleared.push(timer),
        });

        expect(instance.start()).to.equal(true);
        expect(instance.start()).to.equal(false);
        expect(instance.isRunning).to.equal(true);
        expect(timers).to.have.length(1);
        expect(timers[0].delay).to.equal(1000);
        expect(timers[0].unrefCalled).to.equal(true);

        timers[0].callback();
        await waitUntil(() => timers.length > 1);
        expect((await instance.listSnapshots()).length).to.equal(1);
        const scheduledAgain = timers[timers.length - 1];
        expect(scheduledAgain.delay).to.equal(1000);
        expect(scheduledAgain.unrefCalled).to.equal(true);

        expect(instance.stop()).to.equal(true);
        expect(cleared).to.include(scheduledAgain);
        expect(instance.start(0)).to.equal(false);
        expect(instance.start(-5)).to.equal(false);

        const before = timers.length;
        scheduledAgain.callback();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(timers.length).to.equal(before);
        expect(instance.isRunning).to.equal(false);
    });

    it('stops all work after destroy', async function () {
        const { instance } = createSnapshot({
            extra: { intervalMs: 1000, setTimeout: () => ({ unref() {} }) },
        });
        instance.start();
        instance.destroy();
        expect(instance.isRunning).to.equal(false);
        expect(await instance.snapshot()).to.deep.equal({
            skipped: true,
            reason: 'destroyed',
        });
        expect(await instance.restoreIfCorrupt()).to.deep.equal({
            skipped: true,
            reason: 'destroyed',
        });
        expect(instance.start()).to.equal(false);
    });
});
