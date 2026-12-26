const { expect } = require('chai');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Client = require('../../src/Client');
const LocalAuth = require('../../src/authStrategies/LocalAuth');
const NoAuth = require('../../src/authStrategies/NoAuth');
const { LOCK_FILES } = require('../../src/util/BrowserLifecycle');
const ProfileManager = require('../../src/util/ProfileManager');
const {
    DEFAULT_PROFILE_ROOT,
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

describe('Profile management', function () {
    describe('ProfileManager', function () {
        let root;
        let profiles;

        beforeEach(function () {
            resetProfileClaims();
            root = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-profiles-'));
            profiles = new ProfileManager({ root });
        });

        afterEach(function () {
            resetProfileClaims();
            fs.rmSync(root, { recursive: true, force: true });
        });

        it('is exported from the package root with ProfileError', function () {
            const packageRoot = require('../../index');

            expect(packageRoot.ProfileManager).to.equal(ProfileManager);
            expect(packageRoot.ProfileError).to.equal(ProfileError);
            expect(ProfileManager.ProfileManager).to.equal(ProfileManager);
            expect(ProfileManager.ProfileError).to.equal(ProfileError);
        });

        it('defaults the root and accepts the dataPath alias', function () {
            expect(new ProfileManager().root).to.equal(
                path.resolve(DEFAULT_PROFILE_ROOT),
            );
            expect(new ProfileManager({ dataPath: root }).root).to.equal(
                path.resolve(root),
            );
            expect(new ProfileManager({ root }).rmMaxRetries).to.equal(4);
        });

        it('rejects invalid options and profile names without touching disk', function () {
            const badOptions = captureSync(() => new ProfileManager('root'));
            expect(badOptions).to.be.instanceOf(TypeError);

            const badRoot = captureSync(
                () => new ProfileManager({ root: '   ' }),
            );
            expect(badRoot).to.be.instanceOf(ProfileError);
            expect(badRoot.code).to.equal('PROFILE_ROOT_INVALID');

            const badRetries = captureSync(
                () => new ProfileManager({ root, rmMaxRetries: -1 }),
            );
            expect(badRetries).to.be.instanceOf(ProfileError);
            expect(badRetries.code).to.equal('PROFILE_OPTION_INVALID');

            for (const name of ['', '../escape', 'a/b', 'a b', 'a.b', 42]) {
                const error = captureSync(() => profiles.dirFor(name));
                expect(error, String(name)).to.be.instanceOf(ProfileError);
                expect(error.code, String(name)).to.equal(
                    'PROFILE_NAME_INVALID',
                );
            }
            expect(fs.readdirSync(root)).to.deep.equal([]);
        });

        it('uses the LocalAuth session-<name> layout and builds bound strategies', function () {
            const expectedDir = path.join(path.resolve(root), 'session-work');
            expect(profiles.dirFor('work')).to.equal(expectedDir);
            expect(profiles.auth('work')).to.be.instanceOf(LocalAuth);

            const auth = profiles.auth('work');
            expect(auth.clientId).to.equal('work');
            expect(auth.dataPath).to.equal(path.resolve(root));
            expect(auth.rmMaxRetries).to.equal(4);

            const custom = profiles.auth('work', { rmMaxRetries: 2 });
            expect(custom.rmMaxRetries).to.equal(2);
            expect(
                new ProfileManager({ root, rmMaxRetries: 7 }).auth('work')
                    .rmMaxRetries,
            ).to.equal(7);
        });

        it('creates, describes, lists and removes isolated profiles', async function () {
            expect(profiles.exists('work')).to.equal(false);
            expect(profiles.get('work')).to.equal(null);
            expect(profiles.list()).to.deep.equal([]);

            const created = profiles.create('work');
            expect(created.name).to.equal('work');
            expect(created.dir).to.equal(profiles.dirFor('work'));
            expect(created.exists).to.equal(true);
            expect(created.inUse).to.equal(false);
            expect(created.hasSession).to.equal(false);
            expect(created.lockFiles).to.deep.equal([]);
            expect(created.updatedAt).to.be.instanceOf(Date);
            expect(profiles.exists('work')).to.equal(true);

            const workDir = created.dir;
            fs.writeFileSync(path.join(workDir, 'Local State'), '{}');
            fs.writeFileSync(path.join(workDir, 'SingletonLock'), 'stale');
            fs.writeFileSync(
                path.join(workDir, 'DevToolsActivePort'),
                '9222\n',
            );
            fs.writeFileSync(path.join(workDir, 'lockfile'), '');

            const work = profiles.get('work');
            expect(work.hasSession).to.equal(true);
            expect(work.lockFiles).to.have.members([
                'SingletonLock',
                'DevToolsActivePort',
                'lockfile',
            ]);

            profiles.create('zeta');
            profiles.create('alpha');
            fs.mkdirSync(path.join(root, 'Default'));
            fs.mkdirSync(path.join(root, 'session-'));
            fs.mkdirSync(path.join(root, 'session-bad name'));
            fs.writeFileSync(
                path.join(root, 'session-file'),
                'not a directory',
            );
            fs.mkdirSync(path.join(root, 'session-default'));
            fs.mkdirSync(path.join(root, 'session-default', 'Default'));

            expect(
                profiles.list().map((profile) => profile.name),
            ).to.deep.equal(['alpha', 'default', 'work', 'zeta']);
            expect(profiles.get('default').hasSession).to.equal(true);

            expect(await profiles.remove('missing')).to.equal(false);
            expect(await profiles.remove('work')).to.equal(true);
            expect(fs.existsSync(workDir)).to.equal(false);
            expect(profiles.get('work')).to.equal(null);
        });

        it('refuses to remove or clean a profile held by a live client', async function () {
            const created = profiles.create('work');
            const token = claimProfile(created.dir, 'Client');
            try {
                expect(profiles.get('work').inUse).to.equal(true);
                expect(isProfileInUse(created.dir)).to.equal(true);

                const removeError = await capture(profiles.remove('work'));
                expect(removeError).to.be.instanceOf(ProfileError);
                expect(removeError.code).to.equal('PROFILE_IN_USE');
                expect(fs.existsSync(created.dir)).to.equal(true);

                const cleanError = await capture(profiles.cleanupLocks('work'));
                expect(cleanError).to.be.instanceOf(ProfileError);
                expect(cleanError.code).to.equal('PROFILE_IN_USE');
            } finally {
                releaseProfileClaim(created.dir, token);
            }

            expect(profiles.get('work').inUse).to.equal(false);
            expect(await profiles.remove('work')).to.equal(true);
        });

        it('clears stale Chromium lock files but keeps other profile data', async function () {
            expect(await profiles.cleanupLocks('missing')).to.deep.equal([]);

            const created = profiles.create('work');
            for (const lockFile of [...LOCK_FILES, 'lockfile', 'Preferences']) {
                fs.writeFileSync(path.join(created.dir, lockFile), 'content');
            }

            const removed = await profiles.cleanupLocks('work');

            expect(removed).to.deep.equal(LOCK_FILES);
            for (const lockFile of LOCK_FILES) {
                expect(
                    fs.existsSync(path.join(created.dir, lockFile)),
                ).to.equal(false);
            }
            expect(fs.existsSync(path.join(created.dir, 'lockfile'))).to.equal(
                true,
            );
            expect(
                fs.existsSync(path.join(created.dir, 'Preferences')),
            ).to.equal(true);
            expect(getProfileInUse(created.dir)).to.equal(null);
        });

        it('reports a live Chromium process lock instead of deleting it', async function () {
            if (process.platform === 'win32') {
                // Creating symlinks needs Developer Mode or elevated privileges.
                let probeDir;
                try {
                    probeDir = fs.mkdtempSync(path.join(root, 'probe-'));
                    fs.symlinkSync('target', path.join(probeDir, 'link'));
                } catch (ignoredError) {
                    return this.skip();
                }
            }

            const created = profiles.create('work');
            const lockPath = path.join(created.dir, 'SingletonLock');
            try {
                fs.symlinkSync(`${os.hostname()}-${process.pid}`, lockPath);
            } catch (ignoredError) {
                return this.skip();
            }

            const error = await capture(profiles.cleanupLocks('work'));
            expect(error).to.be.instanceOf(Error);
            expect(error.code).to.equal('PROFILE_LOCKED');
            expect(fs.lstatSync(lockPath).isSymbolicLink()).to.equal(true);
        });

        it('builds a Client bound to the profile and rejects a conflicting strategy', function () {
            const client = profiles.client('work', {
                puppeteer: { headless: false },
            });
            expect(client).to.be.instanceOf(Client);
            expect(client.authStrategy).to.be.instanceOf(LocalAuth);
            expect(client.authStrategy.clientId).to.equal('work');
            expect(client.authStrategy.dataPath).to.equal(path.resolve(root));
            expect(client.options.puppeteer.headless).to.equal(false);

            const conflict = captureSync(() =>
                profiles.client('work', { authStrategy: new NoAuth() }),
            );
            expect(conflict).to.be.instanceOf(ProfileError);
            expect(conflict.code).to.equal('PROFILE_AUTH_CONFLICT');

            expect(() => profiles.client('work', 'invalid')).to.throw(
                TypeError,
            );
        });
    });

    describe('LocalAuth userDataDir matching', function () {
        let root;

        beforeEach(function () {
            root = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-local-auth-'));
        });

        afterEach(function () {
            fs.rmSync(root, { recursive: true, force: true });
        });

        it('accepts an equivalent path spelling for its own session directory', async function () {
            const auth = new LocalAuth({ clientId: 'work', dataPath: root });
            const expected = path.join(root, 'session-work');
            const client = {
                options: {
                    puppeteer: {
                        userDataDir: path.join(
                            root,
                            '.',
                            'session-work',
                            '..',
                            'session-work',
                        ),
                    },
                },
            };
            auth.setup(client);

            await auth.beforeBrowserInitialized();

            expect(auth.userDataDir).to.equal(expected);
            expect(client.options.puppeteer.userDataDir).to.equal(expected);
            expect(fs.statSync(expected).isDirectory()).to.equal(true);
        });

        it('rejects a user-supplied directory that belongs to another session', async function () {
            const auth = new LocalAuth({ clientId: 'work', dataPath: root });
            auth.setup({
                options: {
                    puppeteer: { userDataDir: path.join(root, 'other') },
                },
            });

            const error = await capture(auth.beforeBrowserInitialized());
            expect(error).to.be.instanceOf(Error);
            expect(error.message).to.contain(
                'LocalAuth is not compatible with a user-supplied userDataDir.',
            );
        });
    });
});
