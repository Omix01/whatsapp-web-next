const { expect } = require('chai');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    findSystemChrome,
    isMissingBrowserError,
    launchBrowser,
    listSystemChromeCandidates,
    locateBrowserInstall,
} = require('../../src/util/Puppeteer');

const cacheDirectory = path.join(os.tmpdir(), 'puppeteer-cache');
const missingExecutable = path.join(
    os.tmpdir(),
    'not-installed',
    'chrome',
    'chrome.exe',
);

function fakePuppeteer(launch, executablePath = missingExecutable) {
    return {
        executablePath: () => executablePath,
        launch,
    };
}

describe('Puppeteer browser recovery', function () {
    describe('a partially extracted cache', function () {
        let partialCache;
        let partialExecutable;

        before(function () {
            partialCache = fs.mkdtempSync(
                path.join(os.tmpdir(), 'wwebjs-puppeteer-'),
            );
            const versionDirectory = path.join(
                partialCache,
                'chrome',
                'linux-146.0.7680.31',
            );
            fs.mkdirSync(versionDirectory, { recursive: true });
            fs.writeFileSync(path.join(versionDirectory, 'ABOUT'), 'partial');
            partialExecutable = path.join(
                versionDirectory,
                'chrome-linux64',
                'chrome',
            );
        });

        after(function () {
            fs.rmSync(partialCache, { recursive: true, force: true });
        });

        it('uses an installed Chrome without touching the broken build', async function () {
            const seen = [];
            await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    return options;
                }, partialExecutable),
                { headless: true },
                {
                    onWarning: () => {},
                    locateSystemChrome: () => '/opt/google/chrome',
                },
            );

            expect(seen).to.have.length(1);
            expect(seen[0]).to.deep.equal({
                headless: true,
                executablePath: '/opt/google/chrome',
                ignoreDefaultArgs: ['--disable-ipc-flooding-protection'],
            });
            expect(fs.existsSync(partialCache)).to.equal(true);
        });
    });

    describe('isMissingBrowserError', function () {
        it('matches the messages Puppeteer emits for a missing browser', function () {
            const messages = [
                'Could not find Chrome (ver. 146.0.7680.31). This can occur if either',
                'Could not find Chromium (rev. 1234).',
                'The browser folder (/cache/chrome) exists but the executable (/cache/chrome/chrome.exe) is missing',
                'Browser was not found at the configured executablePath (/usr/bin/chromium)',
                'Tried to find the browser at the configured path (/usr/bin/chromium), but no executable was found.',
            ];

            for (const message of messages) {
                expect(
                    isMissingBrowserError(new Error(message)),
                    message,
                ).to.equal(true);
            }
        });

        it('ignores unrelated launch failures', function () {
            expect(
                isMissingBrowserError(
                    new Error(
                        'Failed to launch the browser process: Code: null',
                    ),
                ),
            ).to.equal(false);
            expect(isMissingBrowserError(undefined)).to.equal(false);
        });
    });

    describe('locateBrowserInstall', function () {
        it('finds a Chrome installation and its build id', function () {
            const executable = path.join(
                cacheDirectory,
                'chrome',
                'linux-146.0.7680.31',
                'chrome-linux64',
                'chrome',
            );

            const install = locateBrowserInstall(executable);
            expect(install).to.deep.equal({
                browser: 'chrome',
                buildId: '146.0.7680.31',
                versionDirectory: path.join(
                    cacheDirectory,
                    'chrome',
                    'linux-146.0.7680.31',
                ),
                cacheDirectory,
            });
        });

        it('handles the nested macOS application layout', function () {
            const executable = path.join(
                cacheDirectory,
                'chrome',
                'mac_arm-146.0.7680.31',
                'chrome-mac-arm64',
                'Google Chrome for Testing.app',
                'Contents',
                'MacOS',
                'Google Chrome for Testing',
            );

            const install = locateBrowserInstall(executable);
            expect(install.browser).to.equal('chrome');
            expect(install.buildId).to.equal('146.0.7680.31');
            expect(install.versionDirectory).to.equal(
                path.join(cacheDirectory, 'chrome', 'mac_arm-146.0.7680.31'),
            );
        });

        it('handles the headless shell browser', function () {
            const executable = path.join(
                cacheDirectory,
                'chrome-headless-shell',
                'win64-150.0.1',
                'chrome-headless-shell-win64',
                'chrome-headless-shell.exe',
            );

            const install = locateBrowserInstall(executable);
            expect(install.browser).to.equal('chrome-headless-shell');
            expect(install.buildId).to.equal('150.0.1');
        });

        it('returns null for a browser outside the Puppeteer cache', function () {
            expect(
                locateBrowserInstall(path.join('usr', 'bin', 'google-chrome')),
            ).to.equal(null);
            expect(locateBrowserInstall(null)).to.equal(null);
        });
    });

    describe('findSystemChrome', function () {
        it('prefers explicit browser environment overrides', function () {
            const candidates = listSystemChromeCandidates({
                platform: 'linux',
                env: {
                    CHROME_PATH: '/custom/chrome',
                    CHROME_BIN: '/custom/chromium',
                },
            });

            expect(candidates.slice(0, 2)).to.deep.equal([
                '/custom/chrome',
                '/custom/chromium',
            ]);
        });

        it('lists Chrome, Edge, Chromium and Brave on Windows', function () {
            const candidates = listSystemChromeCandidates({
                platform: 'win32',
                env: {
                    PROGRAMFILES: 'C:\\Program Files',
                    LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local',
                },
            });

            expect(candidates[0]).to.equal(
                path.win32.join(
                    'C:\\Program Files',
                    'Google',
                    'Chrome',
                    'Application',
                    'chrome.exe',
                ),
            );
            for (const expected of [
                path.win32.join(
                    'C:\\Program Files',
                    'Microsoft',
                    'Edge',
                    'Application',
                    'msedge.exe',
                ),
                path.win32.join(
                    'C:\\Users\\test\\AppData\\Local',
                    'Chromium',
                    'Application',
                    'chrome.exe',
                ),
                path.win32.join(
                    'C:\\Program Files',
                    'BraveSoftware',
                    'Brave-Browser',
                    'Application',
                    'brave.exe',
                ),
            ]) {
                expect(candidates).to.include(expected);
            }
        });

        it('lists Chrome, Chromium, Edge and Brave on macOS', function () {
            const candidates = listSystemChromeCandidates({
                platform: 'darwin',
                env: {},
            });

            expect(candidates[0]).to.equal(
                '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            );
            expect(candidates).to.include(
                '/Applications/Chromium.app/Contents/MacOS/Chromium',
            );
            expect(candidates).to.include(
                '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            );
            expect(candidates).to.include(
                '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
            );
        });

        it('lists Chrome, Chromium, Edge and Brave on Linux', function () {
            const candidates = listSystemChromeCandidates({
                platform: 'linux',
                env: {},
            });

            expect(candidates[0]).to.equal('/usr/bin/google-chrome');
            for (const expected of [
                '/usr/bin/chromium',
                '/usr/bin/microsoft-edge',
                '/usr/bin/brave-browser',
                '/snap/bin/chromium',
            ]) {
                expect(candidates).to.include(expected);
            }
        });

        it('returns the first existing candidate and tolerates stat errors', function () {
            const checked = [];
            const found = findSystemChrome({
                platform: 'darwin',
                env: {},
                existsSync: (candidate) => {
                    checked.push(candidate);
                    if (checked.length === 1) {
                        throw new Error('permission denied');
                    }
                    return checked.length === 2;
                },
            });

            expect(found).to.equal(
                '/Applications/Chromium.app/Contents/MacOS/Chromium',
            );
            expect(checked).to.have.length(2);
        });
    });

    describe('launchBrowser', function () {
        it('strips the recovery option before handing options to Puppeteer', async function () {
            const seen = [];
            const result = await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    return { launched: true };
                }),
                { headless: true, repairMissingBrowser: false },
                { onWarning: () => {} },
            );

            expect(result).to.deep.equal({ launched: true });
            expect(seen).to.deep.equal([
                {
                    headless: true,
                    ignoreDefaultArgs: ['--disable-ipc-flooding-protection'],
                },
            ]);
        });

        it('merges the flooding-protection flag into user-ignored default args', async function () {
            const seen = [];
            await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    return { launched: true };
                }),
                {
                    ignoreDefaultArgs: ['--enable-automation'],
                    repairMissingBrowser: false,
                },
                { onWarning: () => {} },
            );

            expect(seen[0].ignoreDefaultArgs).to.deep.equal([
                '--enable-automation',
                '--disable-ipc-flooding-protection',
            ]);
        });

        it('does not duplicate the flooding-protection flag', async function () {
            const seen = [];
            await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    return { launched: true };
                }),
                {
                    ignoreDefaultArgs: ['--disable-ipc-flooding-protection'],
                    repairMissingBrowser: false,
                },
                { onWarning: () => {} },
            );

            expect(seen[0].ignoreDefaultArgs).to.deep.equal([
                '--disable-ipc-flooding-protection',
            ]);
        });

        it('respects ignoreDefaultArgs: true', async function () {
            const seen = [];
            await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    return { launched: true };
                }),
                { ignoreDefaultArgs: true, repairMissingBrowser: false },
                { onWarning: () => {} },
            );

            expect(seen[0].ignoreDefaultArgs).to.equal(true);
        });

        it('retries with the system Chrome when Puppeteer reports a missing browser', async function () {
            let attempts = 0;
            const seen = [];
            await launchBrowser(
                fakePuppeteer(async (options) => {
                    seen.push(options);
                    attempts += 1;
                    if (attempts === 1) {
                        throw new Error(
                            'Could not find Chrome (ver. 146.0.7680.31).',
                        );
                    }
                    return { launched: true };
                }, process.execPath),
                { headless: true },
                {
                    onWarning: () => {},
                    locateSystemChrome: () => '/opt/google/chrome',
                },
            );

            expect(attempts).to.equal(2);
            expect(seen[1].executablePath).to.equal('/opt/google/chrome');
            expect(seen[1].ignoreDefaultArgs).to.deep.equal([
                '--disable-ipc-flooding-protection',
            ]);
        });

        it('respects an explicit executablePath', async function () {
            const error = new Error(
                'Browser was not found at the configured executablePath (/custom/chrome)',
            );
            let caught;
            try {
                await launchBrowser(
                    fakePuppeteer(async () => {
                        throw error;
                    }),
                    { executablePath: '/custom/chrome' },
                    {
                        onWarning: () => {},
                        locateSystemChrome: () => '/opt/google/chrome',
                    },
                );
            } catch (thrown) {
                caught = thrown;
            }

            expect(caught).to.equal(error);
        });

        it('rethrows when nothing can be recovered', async function () {
            const error = new Error(
                'Could not find Chrome (ver. 146.0.7680.31).',
            );
            let caught;
            try {
                await launchBrowser(
                    fakePuppeteer(async () => {
                        throw error;
                    }),
                    {},
                    {
                        onWarning: () => {},
                        locateSystemChrome: () => null,
                    },
                );
            } catch (thrown) {
                caught = thrown;
            }

            expect(caught).to.equal(error);
        });
    });
});
