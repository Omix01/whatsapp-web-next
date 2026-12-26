const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const RemoteAuth = require('../../src/authStrategies/RemoteAuth');
const REMOTE_AUTH_PATH = require.resolve('../../src/authStrategies/RemoteAuth');
const originalSetInterval = global.setInterval;
const originalClearInterval = global.clearInterval;
async function captureRejection(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    return null;
}

/**
 * Loads RemoteAuth with a stubbed `archiver` module. `archiver` is captured at
 * module load time, so this is the only way to exercise both archive shapes
 * without adding a mocking dependency.
 *
 * @param {Function|object} archiverStub - replacement for `require('archiver')`
 * @returns {typeof import('../../src/authStrategies/RemoteAuth')} RemoteAuth class
 */
function loadRemoteAuthWithArchiver(archiverStub) {
    const originalLoad = Module._load;
    const cached = require.cache[REMOTE_AUTH_PATH];
    delete require.cache[REMOTE_AUTH_PATH];
    Module._load = function (request, parent, isMain) {
        if (request === 'archiver') return archiverStub;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require('../../src/authStrategies/RemoteAuth');
    } finally {
        Module._load = originalLoad;
        if (cached) {
            require.cache[REMOTE_AUTH_PATH] = cached;
        } else {
            delete require.cache[REMOTE_AUTH_PATH];
        }
    }
}

class FakeArchive extends EventEmitter {
    constructor(calls) {
        super();
        this.calls = calls;
    }

    pipe(destination) {
        this.calls.piped = true;
        this.destination = destination;
        return destination;
    }

    directory(directory, prefix) {
        this.calls.directory = { directory, prefix };
        return this;
    }

    finalize() {
        this.calls.finalized = true;
        this.destination.end('zip');
    }
}

async function compressWith(archiverStub) {
    const RemoteAuth = loadRemoteAuthWithArchiver(archiverStub);
    const workspace = fs.mkdtempSync(
        path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
    );
    try {
        const sessionDir = path.join(workspace, 'session');
        fs.mkdirSync(sessionDir, { recursive: true });
        const remote = new RemoteAuth({
            clientId: 'unit',
            dataPath: workspace,
            store: {},
            backupSyncIntervalMs: 60000,
        });
        remote.sessionName = 'RemoteAuth-unit';
        remote.userDataDir = sessionDir;
        remote.tempDir = path.join(workspace, 'temp');

        const outputPath = await remote.compressSession();
        return {
            outputPath,
            content: fs.readFileSync(outputPath, 'utf8'),
        };
    } finally {
        fs.rmSync(workspace, { recursive: true, force: true });
    }
}

describe('RemoteAuth', function () {
    it('falls back to the archiver factory when ZipArchive is unavailable', async function () {
        const calls = {};
        const archiverFactory = function (format) {
            calls.factoryFormat = format;
            return new FakeArchive(calls);
        };

        const result = await compressWith(archiverFactory);

        expect(calls.factoryFormat).to.equal('zip');
        expect(calls.finalized).to.equal(true);
        expect(calls.directory).to.deep.equal({
            directory: path.join(path.dirname(result.outputPath), 'temp'),
            prefix: false,
        });
        expect(result.content).to.equal('zip');
    });

    it('uses the archiver 8 ZipArchive class when it is available', async function () {
        const calls = {};
        function archiverWithClass() {
            throw new Error('factory must not be used for archiver 8');
        }
        archiverWithClass.ZipArchive = class extends FakeArchive {
            constructor() {
                super(calls);
                calls.usedClass = true;
            }
        };

        const result = await compressWith(archiverWithClass);

        expect(calls.usedClass).to.equal(true);
        expect(calls.factoryFormat).to.equal(undefined);
        expect(calls.finalized).to.equal(true);
        expect(result.content).to.equal('zip');
    });

    function stubIntervals() {
        const intervals = [];
        global.setInterval = (fn, ms) => {
            const handle = {
                fn,
                ms,
                cleared: false,
                unrefCalled: false,
                unref() {
                    this.unrefCalled = true;
                },
            };
            intervals.push(handle);
            return handle;
        };
        global.clearInterval = (handle) => {
            if (handle) handle.cleared = true;
        };
        return intervals;
    }

    function restoreIntervals() {
        global.setInterval = originalSetInterval;
        global.clearInterval = originalClearInterval;
    }

    function createRemote(workspace, sessionExists) {
        const remote = new RemoteAuth({
            clientId: 'unit',
            dataPath: workspace,
            store: { sessionExists },
            backupSyncIntervalMs: 60000,
        });
        remote.sessionName = 'RemoteAuth-unit';
        remote.userDataDir = path.join(workspace, 'session');
        return remote;
    }

    it('replaces the previous backup interval on re-ready and clears it on destroy', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
        );
        const intervals = stubIntervals();
        try {
            const remote = createRemote(workspace, async () => true);

            await remote.afterAuthReady();
            await remote.afterAuthReady();

            expect(intervals).to.have.length(2);
            expect(intervals[0].cleared).to.equal(true);
            expect(intervals[0].unrefCalled).to.equal(true);
            expect(intervals[1].cleared).to.equal(false);
            expect(intervals[1].unrefCalled).to.equal(true);
            expect(remote.backupSync).to.equal(intervals[1]);

            await remote.destroy();

            expect(intervals[1].cleared).to.equal(true);
            expect(remote.backupSync).to.equal(null);
        } finally {
            restoreIntervals();
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });

    it('does not overlap periodic backups while one is still running', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
        );
        const intervals = stubIntervals();
        try {
            const remote = createRemote(workspace, async () => true);
            let resolveBackup;
            let calls = 0;
            remote.storeRemoteSession = () => {
                calls += 1;
                return new Promise((resolve) => {
                    resolveBackup = resolve;
                });
            };

            await remote.afterAuthReady();
            const interval = intervals[0];
            interval.fn();
            interval.fn();
            await new Promise((resolve) => setImmediate(resolve));
            expect(calls).to.equal(1);

            resolveBackup();
            await new Promise((resolve) => setImmediate(resolve));
            interval.fn();
            await new Promise((resolve) => setImmediate(resolve));
            expect(calls).to.equal(2);

            resolveBackup();
            await new Promise((resolve) => setImmediate(resolve));
            await remote.destroy();
        } finally {
            restoreIntervals();
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });

    it('cancels a pending initial backup delay when destroyed', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
        );
        const intervals = stubIntervals();
        try {
            const remote = createRemote(workspace, async () => false);
            let saves = 0;
            remote.storeRemoteSession = async () => {
                saves += 1;
            };

            const pending = remote.afterAuthReady();
            await new Promise((resolve) => setImmediate(resolve));
            expect(remote._initialBackupTimer).to.not.equal(null);

            await remote.destroy();
            await pending;

            expect(remote._initialBackupTimer).to.equal(null);
            expect(intervals).to.have.length(0);
            expect(saves).to.equal(0);
        } finally {
            restoreIntervals();
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });

    it('rejects invalid archives and removes the temporary session zip', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
        );
        try {
            const remote = createRemote(workspace, async () => true);
            fs.mkdirSync(remote.userDataDir, { recursive: true });
            const archivePath = path.join(workspace, 'invalid.zip');
            fs.writeFileSync(archivePath, 'not a zip archive');

            const error = await captureRejection(
                remote.unCompressSession(archivePath),
            );

            expect(error).to.be.instanceOf(Error);
            expect(fs.existsSync(archivePath)).to.equal(false);
        } finally {
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });

    it('reports read stream errors instead of leaving them unhandled', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
        );
        try {
            const remote = createRemote(workspace, async () => true);
            fs.mkdirSync(remote.userDataDir, { recursive: true });
            const missing = path.join(workspace, 'missing.zip');

            const error = await captureRejection(
                remote.unCompressSession(missing),
            );

            expect(error).to.be.instanceOf(Error);
            expect(error.code).to.equal('ENOENT');
        } finally {
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });

    it('fails clearly when any optional dependency is missing', function () {
        const RemoteAuthWithoutArchiver = loadRemoteAuthWithArchiver(undefined);
        expect(
            () =>
                new RemoteAuthWithoutArchiver({
                    clientId: 'unit',
                    dataPath: os.tmpdir(),
                    store: {},
                    backupSyncIntervalMs: 60000,
                }),
        ).to.throw(/Optional Dependencies/);
    });
});
