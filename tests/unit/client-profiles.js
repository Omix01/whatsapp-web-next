const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const CLIENT_PATH = require.resolve('../../src/Client');
const LocalAuth = require('../../src/authStrategies/LocalAuth');
const NoAuth = require('../../src/authStrategies/NoAuth');
const {
    ProfileError,
    claimProfile,
    getProfileInUse,
    isProfileInUse,
    releaseProfileClaim,
    resetProfileClaims,
} = require('../../src/util/ProfileLocks');

async function capture(promise) {
    try {
        await promise;
        return null;
    } catch (error) {
        return error;
    }
}

function captureSync(fn) {
    try {
        fn();
        return null;
    } catch (error) {
        return error;
    }
}

class FakePage extends EventEmitter {
    constructor() {
        super();
        this.gotoCalls = [];
        this.userAgents = [];
    }

    async goto(url, options) {
        this.gotoCalls.push({ url, options });
    }

    async setUserAgent(value) {
        this.userAgents.push(value);
    }

    async evaluate() {
        return undefined;
    }
}

function createFakeBrowser(page = new FakePage()) {
    let connected = true;
    return {
        page,
        pages: async () => [page],
        newPage: async () => page,
        isConnected: () => connected,
        close: async () => {
            connected = false;
        },
    };
}

function loadClientWithPuppeteer(fakePuppeteer) {
    const originalLoad = Module._load;
    const originalClient = require.cache[CLIENT_PATH];
    delete require.cache[CLIENT_PATH];
    Module._load = function (request, parent, isMain) {
        if (
            request === 'puppeteer' &&
            parent &&
            parent.filename === CLIENT_PATH
        ) {
            return fakePuppeteer;
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require(CLIENT_PATH);
    } finally {
        Module._load = originalLoad;
        if (originalClient) require.cache[CLIENT_PATH] = originalClient;
        else delete require.cache[CLIENT_PATH];
    }
}

function createProfileClient(fakePuppeteer, auth, options = {}) {
    const FreshClient = loadClientWithPuppeteer(fakePuppeteer);
    const client = new FreshClient({
        userAgent: 'TestAgent/1.0',
        ...options,
        authStrategy: auth,
    });
    client.initWebVersionCache = async () => {};
    client.inject = async () => {};
    return client;
}

function canCreateSymlink(dir) {
    const probe = path.join(dir, '.symlink-probe');
    try {
        fs.symlinkSync('target', probe);
        fs.unlinkSync(probe);
        return true;
    } catch (ignoredError) {
        try {
            fs.unlinkSync(probe);
        } catch (ignoredErrorRelease) {
            // Nothing to clean up.
        }
        return false;
    }
}

describe('Client profile lifecycle wiring', function () {
    let root;

    beforeEach(function () {
        resetProfileClaims();
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-client-profile-'));
    });

    afterEach(function () {
        resetProfileClaims();
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('claims the profile, clears stale locks, hardens args and releases on destroy', async function () {
        const profileDir = path.join(root, 'session-work');
        fs.mkdirSync(profileDir);
        const staleLock = path.join(profileDir, 'SingletonLock');
        fs.writeFileSync(staleLock, 'stale');

        const launches = [];
        const browser = createFakeBrowser();
        const fakePuppeteer = {
            launch: async (options) => {
                launches.push({
                    options,
                    lockPresentAtLaunch: fs.existsSync(staleLock),
                });
                return browser;
            },
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            {
                puppeteer: {
                    executablePath: 'fake-chrome',
                    args: [
                        '--caller-arg',
                        '--disable-blink-features=AutomationControlled',
                    ],
                },
            },
        );

        await client.initialize();

        expect(launches).to.have.length(1);
        expect(launches[0].lockPresentAtLaunch).to.equal(false);
        expect(launches[0].options.userDataDir).to.equal(profileDir);
        const args = launches[0].options.args;
        expect(args).to.include('--caller-arg');
        expect(args).to.include('--user-agent=TestAgent/1.0');
        expect(
            args.filter(
                (arg) =>
                    arg === '--disable-blink-features=AutomationControlled',
            ),
        ).to.have.length(1);
        expect(isProfileInUse(profileDir)).to.equal(true);
        expect(getProfileInUse(profileDir).owner).to.equal('Client');

        await client.destroy();

        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('releases the profile claim when launching fails', async function () {
        const profileDir = path.join(root, 'session-work');
        fs.mkdirSync(profileDir);
        const staleLock = path.join(profileDir, 'SingletonLock');
        fs.writeFileSync(staleLock, 'stale');
        const fakePuppeteer = {
            launch: async () => {
                throw new Error('launch failed');
            },
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            { puppeteer: { executablePath: 'fake-chrome' } },
        );

        const error = await capture(client.initialize());

        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.equal('launch failed');
        expect(fs.existsSync(staleLock)).to.equal(false);
        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('closes the browser and releases resources when initialization fails after launch', async function () {
        const profileDir = path.join(root, 'session-work');
        fs.mkdirSync(profileDir);
        const page = new FakePage();
        const browser = createFakeBrowser(page);
        const close = browser.close;
        let closes = 0;
        browser.close = async () => {
            closes += 1;
            await close();
        };
        const auth = new LocalAuth({ clientId: 'work', dataPath: root });
        const destroy = auth.destroy.bind(auth);
        let destroyed = 0;
        auth.destroy = async () => {
            destroyed += 1;
            await destroy();
        };
        const client = createProfileClient(
            { launch: async () => browser },
            auth,
            { puppeteer: { executablePath: 'fake-chrome' } },
        );
        client.inject = async () => {
            throw new Error('inject failed');
        };

        const error = await capture(client.initialize());

        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.equal('inject failed');
        expect(closes).to.equal(1);
        expect(destroyed).to.equal(1);
        expect(page.listenerCount('framenavigated')).to.equal(0);
        expect(client.pupBrowser).to.equal(null);
        expect(client.pupPage).to.equal(null);
        expect(client._framenavigatedListener).to.equal(null);
        expect(client._framenavigatedRegistered).to.equal(false);
        expect(client._wppBridge.unavailableReason).to.equal('disposed');
        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('rejects duplicate initialize while connected and allows it after destroy', async function () {
        const profileDir = path.join(root, 'session-work');
        let launches = 0;
        const fakePuppeteer = {
            launch: async () => {
                launches += 1;
                return createFakeBrowser();
            },
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            { puppeteer: { executablePath: 'fake-chrome' } },
        );

        await client.initialize();
        const error = await capture(client.initialize());

        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.equal(
            'Client is already initialized. Call destroy() before initializing again.',
        );
        expect(launches).to.equal(1);
        expect(isProfileInUse(profileDir)).to.equal(true);

        await client.destroy();
        expect(isProfileInUse(profileDir)).to.equal(false);

        await client.initialize();
        expect(launches).to.equal(2);
        expect(isProfileInUse(profileDir)).to.equal(true);

        await client.destroy();
        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('rejects a second client on the same profile before launching it', async function () {
        const profileDir = path.join(root, 'session-work');
        let launches = 0;
        const fakePuppeteer = {
            launch: async () => {
                launches += 1;
                return createFakeBrowser();
            },
        };
        const makeClient = () =>
            createProfileClient(
                fakePuppeteer,
                new LocalAuth({ clientId: 'work', dataPath: root }),
                { puppeteer: { executablePath: 'fake-chrome' } },
            );
        const first = makeClient();
        const second = makeClient();
        await first.initialize();

        const error = await capture(second.initialize());

        expect(error).to.be.instanceOf(ProfileError);
        expect(error.code).to.equal('PROFILE_IN_USE');
        expect(launches).to.equal(1);
        expect(isProfileInUse(profileDir)).to.equal(true);

        await first.destroy();

        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('reports a live lock without launching and releases its claim', async function () {
        if (!canCreateSymlink(root)) return this.skip();
        const profileDir = path.join(root, 'session-work');
        fs.mkdirSync(profileDir);
        const lockPath = path.join(profileDir, 'SingletonLock');
        fs.symlinkSync(`${os.hostname()}-${process.pid}`, lockPath);
        let launches = 0;
        const fakePuppeteer = {
            launch: async () => {
                launches += 1;
                return createFakeBrowser();
            },
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            { puppeteer: { executablePath: 'fake-chrome' } },
        );

        const error = await capture(client.initialize());

        expect(error).to.be.instanceOf(Error);
        expect(error.code).to.equal('PROFILE_LOCKED');
        expect(launches).to.equal(0);
        expect(isProfileInUse(profileDir)).to.equal(false);
        expect(fs.lstatSync(lockPath).isSymbolicLink()).to.equal(true);
    });

    it('releases the profile claim when browser close fails on destroy', async function () {
        const profileDir = path.join(root, 'session-work');
        const browser = createFakeBrowser();
        const fakePuppeteer = {
            launch: async () => browser,
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            { puppeteer: { executablePath: 'fake-chrome' } },
        );
        await client.initialize();
        expect(isProfileInUse(profileDir)).to.equal(true);
        browser.close = async () => {
            throw new Error('close failed');
        };

        const error = await capture(client.destroy());

        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.equal('close failed');
        expect(isProfileInUse(profileDir)).to.equal(false);
    });

    it('releases the profile claim after logout removes the session', async function () {
        const profileDir = path.join(root, 'session-work');
        const fakePuppeteer = {
            launch: async () => createFakeBrowser(),
        };
        const client = createProfileClient(
            fakePuppeteer,
            new LocalAuth({ clientId: 'work', dataPath: root }),
            { puppeteer: { executablePath: 'fake-chrome' } },
        );
        await client.initialize();
        expect(isProfileInUse(profileDir)).to.equal(true);

        await client.logout();

        expect(isProfileInUse(profileDir)).to.equal(false);
        expect(fs.existsSync(profileDir)).to.equal(false);
    });

    it('does not claim a profile when connecting to an existing browser', async function () {
        const browser = createFakeBrowser();
        let connectCalls = 0;
        const fakePuppeteer = {
            launch: async () => {
                throw new Error('should not launch');
            },
            connect: async () => {
                connectCalls += 1;
                return browser;
            },
        };
        const client = createProfileClient(fakePuppeteer, new NoAuth(), {
            puppeteer: {
                browserWSEndpoint: 'ws://127.0.0.1:1/devtools/browser/x',
            },
        });

        await client.initialize();

        expect(connectCalls).to.equal(1);
        expect(client._profileClaim).to.equal(null);
    });

    it('releases the profile claim across repeated initialize and destroy cycles', async function () {
        const profileDir = path.join(root, 'session-work');
        let launches = 0;
        const fakePuppeteer = {
            launch: async () => {
                launches += 1;
                return createFakeBrowser();
            },
        };
        for (let cycle = 0; cycle < 15; cycle += 1) {
            const client = createProfileClient(
                fakePuppeteer,
                new LocalAuth({ clientId: 'work', dataPath: root }),
                { puppeteer: { executablePath: 'fake-chrome' } },
            );
            await client.initialize();
            expect(isProfileInUse(profileDir)).to.equal(true);
            await client.destroy();
            expect(isProfileInUse(profileDir)).to.equal(false);
            expect(getProfileInUse(profileDir)).to.equal(null);
        }
        expect(launches).to.equal(15);
    });

    it('keeps its current claim when switching to a busy profile fails', function () {
        const workDir = path.join(root, 'session-work');
        const busyDir = path.join(root, 'session-busy');
        const otherClaim = claimProfile(busyDir, 'Other');
        const client = createProfileClient(
            { launch: async () => createFakeBrowser() },
            new NoAuth(),
            {},
        );
        try {
            expect(client._claimProfile(workDir)).to.equal(true);
            const error = captureSync(() => client._claimProfile(busyDir));

            expect(error).to.be.instanceOf(ProfileError);
            expect(error.code).to.equal('PROFILE_IN_USE');
            expect(client._profileClaim.dir).to.equal(workDir);
            expect(isProfileInUse(workDir)).to.equal(true);
            expect(getProfileInUse(workDir).owner).to.equal('Client');
        } finally {
            client._releaseProfileClaim();
            releaseProfileClaim(busyDir, otherClaim);
        }
        expect(isProfileInUse(workDir)).to.equal(false);
        expect(isProfileInUse(busyDir)).to.equal(false);
    });
});
