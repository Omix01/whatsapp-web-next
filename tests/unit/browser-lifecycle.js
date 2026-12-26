const { expect } = require('chai');
const os = require('os');
const path = require('path');

const {
    BrowserLifecycle,
    BrowserLifecycleError,
    LOCK_FILES,
    detectContainer,
    detectRoot,
    isProcessAlive,
    parseLockTarget,
} = require('../../src/util/BrowserLifecycle');

const CONTAINER_ARGS = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
];

function fakeFs(entries = {}) {
    const removed = [];
    const stats = new Map(Object.entries(entries));
    return {
        removed,
        lstatSync(target) {
            if (!stats.has(target)) {
                const error = new Error('ENOENT');
                error.code = 'ENOENT';
                throw error;
            }
            const entry = stats.get(target);
            return {
                isSymbolicLink: () => Boolean(entry.symlink),
            };
        },
        readlinkSync(target) {
            return stats.get(target).target;
        },
        unlinkSync(target) {
            if (!stats.has(target)) {
                const error = new Error('ENOENT');
                error.code = 'ENOENT';
                throw error;
            }
            stats.delete(target);
            removed.push(target);
        },
        stats,
    };
}

function entry(symlink, target) {
    return { symlink, target };
}

describe('core BrowserLifecycle', function () {
    describe('launch args and environment detection', function () {
        it('adds only the automation flag on a normal desktop', function () {
            const lifecycle = new BrowserLifecycle({
                root: false,
                container: false,
            });
            const args = lifecycle.buildLaunchArgs([
                '--user-data-dir=/tmp/profile',
            ]);

            expect(args).to.deep.equal([
                '--user-data-dir=/tmp/profile',
                '--disable-blink-features=AutomationControlled',
            ]);
            expect(args).to.not.include('--no-sandbox');
        });

        it('adds container flags for root or container environments without duplicating them', function () {
            const rootLifecycle = new BrowserLifecycle({
                root: true,
                container: false,
            });
            expect(
                rootLifecycle.buildLaunchArgs([
                    '--no-sandbox',
                    '--window-size=800,600',
                ]),
            ).to.deep.equal([
                '--no-sandbox',
                '--window-size=800,600',
                '--disable-blink-features=AutomationControlled',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
            ]);

            const containerLifecycle = new BrowserLifecycle({
                root: false,
                container: true,
            });
            expect(containerLifecycle.buildLaunchArgs()).to.deep.equal([
                '--disable-blink-features=AutomationControlled',
                ...CONTAINER_ARGS,
            ]);
        });

        it('detects root, containers and parses lock targets', function () {
            expect(detectRoot({ getuid: () => 0 })).to.equal(true);
            expect(detectRoot({ getuid: () => 1000 })).to.equal(false);
            expect(
                detectRoot({
                    getuid: () => {
                        throw new Error('unsupported');
                    },
                }),
            ).to.equal(false);

            expect(
                detectContainer({
                    fsImpl: {
                        existsSync: (target) => target === '/.dockerenv',
                    },
                    dockerenvPath: '/.dockerenv',
                }),
            ).to.equal(true);
            expect(
                detectContainer({
                    fsImpl: {
                        existsSync: () => false,
                        readFileSync: () => '12:cpu:/kubepods/burstable/pod1',
                    },
                    dockerenvPath: '/.dockerenv',
                    cgroupPath: '/proc/1/cgroup',
                }),
            ).to.equal(true);
            expect(
                detectContainer({
                    fsImpl: {
                        existsSync: () => false,
                        readFileSync: () => '0::/init.scope',
                    },
                }),
            ).to.equal(false);

            expect(parseLockTarget('host-123')).to.deep.equal({
                hostname: 'host',
                pid: 123,
            });
            expect(parseLockTarget('host-not-a-pid')).to.equal(null);
            expect(parseLockTarget(null)).to.equal(null);

            expect(isProcessAlive(1, () => true)).to.equal(true);
            expect(
                isProcessAlive(1, () => {
                    throw new Error('ESRCH');
                }),
            ).to.equal(false);
        });

        it('rejects non-array launch args', function () {
            const lifecycle = new BrowserLifecycle();
            expect(() => lifecycle.buildLaunchArgs('--no-sandbox')).to.throw(
                TypeError,
            );
        });
    });

    describe('profile lock cleanup', function () {
        it('removes stale symlinks and regular lock files', async function () {
            const profile = '/tmp/profile';
            const fsImpl = fakeFs({
                [path.join(profile, 'SingletonLock')]: entry(true, 'other-999'),
                [path.join(profile, 'DevToolsActivePort')]: entry(false),
            });
            const lifecycle = new BrowserLifecycle({
                userDataDir: profile,
                fsImpl,
                hostname: 'host',
                kill: () => true,
            });

            const removed = await lifecycle.cleanupProfileLocks();

            expect(removed).to.deep.equal([
                'SingletonLock',
                'DevToolsActivePort',
            ]);
            expect(fsImpl.removed).to.deep.equal([
                path.join(profile, 'SingletonLock'),
                path.join(profile, 'DevToolsActivePort'),
            ]);
        });

        it('treats a lock held by a live same-host process as live', async function () {
            const profile = '/tmp/profile';
            const lockPath = path.join(profile, 'SingletonLock');
            const fsImpl = fakeFs({
                [lockPath]: entry(true, 'host-4242'),
            });
            const lifecycle = new BrowserLifecycle({
                userDataDir: profile,
                fsImpl,
                hostname: 'host',
                kill: (pid) => pid === 4242,
            });

            let caught = null;
            try {
                await lifecycle.cleanupProfileLocks();
            } catch (error) {
                caught = error;
            }

            expect(caught).to.be.instanceOf(BrowserLifecycleError);
            expect(caught.code).to.equal('PROFILE_LOCKED');
            expect(fsImpl.removed).to.deep.equal([]);
            expect(fsImpl.stats.has(lockPath)).to.equal(true);
        });

        it('removes a same-host lock when the recorded PID is dead', async function () {
            const profile = '/tmp/profile';
            const lockPath = path.join(profile, 'SingletonLock');
            const fsImpl = fakeFs({
                [lockPath]: entry(true, 'host-4242'),
            });
            const lifecycle = new BrowserLifecycle({
                userDataDir: profile,
                fsImpl,
                hostname: 'host',
                kill: () => {
                    const error = new Error('ESRCH');
                    error.code = 'ESRCH';
                    throw error;
                },
            });

            const removed = await lifecycle.cleanupProfileLocks();
            expect(removed).to.deep.equal(['SingletonLock']);
            expect(fsImpl.stats.has(lockPath)).to.equal(false);
        });

        it('retries EPERM/EBUSY removals and then surfaces a typed error', async function () {
            const profile = '/tmp/profile';
            const sleeps = [];
            let attempts = 0;
            const fsImpl = {
                lstatSync: () => ({ isSymbolicLink: () => false }),
                unlinkSync: (file) => {
                    if (!String(file).endsWith('SingletonLock')) return;
                    attempts += 1;
                    if (attempts <= 2) {
                        const error = new Error('busy');
                        error.code = attempts === 1 ? 'EPERM' : 'EBUSY';
                        throw error;
                    }
                },
            };
            const lifecycle = new BrowserLifecycle({
                userDataDir: profile,
                fsImpl,
                sleep: (ms) => {
                    sleeps.push(ms);
                    return Promise.resolve();
                },
                retryDelaysMs: [1, 2, 3],
            });

            const removed = await lifecycle.cleanupProfileLocks();
            expect(removed).to.deep.equal(LOCK_FILES);
            expect(attempts).to.equal(3);
            expect(sleeps).to.deep.equal([1, 2]);

            const failingFs = {
                lstatSync: () => ({ isSymbolicLink: () => false }),
                unlinkSync: (target) => {
                    const error = new Error('still locked');
                    error.code = 'EPERM';
                    error.path = target;
                    throw error;
                },
            };
            const failing = new BrowserLifecycle({
                userDataDir: profile,
                fsImpl: failingFs,
                sleep: () => Promise.resolve(),
                retryDelaysMs: [1, 2],
            });

            let caught = null;
            try {
                await failing.cleanupProfileLocks();
            } catch (error) {
                caught = error;
            }
            expect(caught).to.be.instanceOf(BrowserLifecycleError);
            expect(caught.code).to.equal('PROFILE_LOCK_REMOVE_FAILED');
        });

        it('resolves profile paths with spaces on the current platform', async function () {
            const profile = path.join(os.tmpdir(), 'wwjs test user', 'profile');
            const seen = [];
            const fsImpl = {
                lstatSync: () => ({ isSymbolicLink: () => false }),
                unlinkSync: (target) => {
                    seen.push(target);
                },
            };
            const lifecycle = new BrowserLifecycle({
                fsImpl,
                retryDelaysMs: [],
            });

            await lifecycle.cleanupProfileLocks(profile);

            expect(seen).to.have.length(LOCK_FILES.length);
            expect(seen[0]).to.equal(path.join(profile, 'SingletonLock'));
            expect(seen.every((target) => path.isAbsolute(target))).to.equal(
                true,
            );
            expect(
                seen.some((target) => target.includes('wwjs test user')),
            ).to.equal(true);
        });

        it('requires a userDataDir and tolerates missing lock files', async function () {
            const lifecycle = new BrowserLifecycle({ fsImpl: fakeFs({}) });

            expect(
                await lifecycle.cleanupProfileLocks('/tmp/empty'),
            ).to.deep.equal([]);
            let caught = null;
            try {
                await lifecycle.cleanupProfileLocks('');
            } catch (error) {
                caught = error;
            }
            expect(caught).to.be.instanceOf(TypeError);
        });
    });

    describe('recycle mutex and destroy', function () {
        it('runs at most one recycle at a time and shares the in-flight promise', async function () {
            let release;
            let calls = 0;
            const lifecycle = new BrowserLifecycle({
                recycleHandler: ({ reason, signal }) => {
                    calls += 1;
                    expect(signal.aborted).to.equal(false);
                    return new Promise((resolve) => {
                        release = () => resolve(`done:${reason}`);
                    });
                },
            });

            const first = lifecycle.recycle('idle');
            const second = lifecycle.recycle('manual');
            expect(calls).to.equal(1);
            expect(second).to.equal(first);

            const waited = lifecycle.waitForRecycle();
            expect(waited).to.equal(first);

            release();
            expect(await first).to.equal('done:idle');
            expect(await second).to.equal('done:idle');
            expect(calls).to.equal(1);
            expect(await lifecycle.waitForRecycle()).to.equal(undefined);
        });

        it('rejects when no handler is configured and after destroy', async function () {
            const lifecycle = new BrowserLifecycle();
            let caught = null;
            try {
                await lifecycle.recycle('idle');
            } catch (error) {
                caught = error;
            }
            expect(caught).to.be.instanceOf(BrowserLifecycleError);
            expect(caught.code).to.equal('RECYCLE_HANDLER_MISSING');

            lifecycle.destroy();
            caught = null;
            try {
                await lifecycle.recycle('idle', () => 'never');
            } catch (error) {
                caught = error;
            }
            expect(caught).to.be.instanceOf(BrowserLifecycleError);
            expect(caught.code).to.equal('LIFECYCLE_DESTROYED');
        });

        it('destroy aborts an in-flight recycle and bumps generation once', async function () {
            let bumps = 0;
            let aborted = false;
            let notifyAbort;
            const abortSeen = new Promise((resolve) => {
                notifyAbort = resolve;
            });
            const lifecycle = new BrowserLifecycle({
                bumpGeneration: () => {
                    bumps += 1;
                },
                recycleHandler: ({ signal }) =>
                    new Promise((resolve, reject) => {
                        signal.addEventListener('abort', () => {
                            aborted = true;
                            notifyAbort();
                            reject(signal.reason);
                        });
                        void resolve;
                    }),
            });

            const inFlight = lifecycle.recycle('watchdog');
            const observed = inFlight.catch((error) => error);

            lifecycle.destroy();
            lifecycle.destroy();
            await abortSeen;

            const error = await observed;
            expect(aborted).to.equal(true);
            expect(error).to.be.instanceOf(BrowserLifecycleError);
            expect(error.code).to.equal('RECYCLE_ABORTED');
            expect(lifecycle.isDestroyed).to.equal(true);
            expect(bumps).to.equal(1);
        });
    });
});
