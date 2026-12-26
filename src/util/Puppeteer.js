const fs = require('fs');
const path = require('path');

const BROWSER_DIRECTORIES = ['chrome', 'chrome-headless-shell'];

const MISSING_BROWSER_MESSAGE =
    /Could not find (?:Chrome|Chromium|Firefox)|browser folder .+ exists but the executable .+ is missing|Browser was not found at the configured executablePath|Tried to find the browser at the configured path .+ but no executable was found/;

const VERSION_DIRECTORY = /^(?:linux|linux_arm|mac|mac_arm|win32|win64)-(.+)$/;

const exposedFunctionsByPage = new WeakMap();

function exposureState(page) {
    let state = exposedFunctionsByPage.get(page);
    if (!state) {
        state = new Map();
        exposedFunctionsByPage.set(page, state);
    }
    return state;
}

/**
 * Check several page bindings in one CDP round-trip so subsequent
 * `exposeFunctionIfAbsent` calls do not issue one evaluate per binding.
 *
 * @param {object} page - Puppeteer Page instance
 * @param {string[]} names
 * @returns {Promise<void>}
 */
async function prefetchExposedFunctions(page, names) {
    if (!Array.isArray(names) || names.length === 0) return;
    const state = exposureState(page);
    const unchecked = names.filter((name) => !state.has(name));
    if (unchecked.length === 0) return;

    const results = await page.evaluate((names) => {
        return names.map((name) => Boolean(window[name]));
    }, unchecked);
    if (!Array.isArray(results)) return;
    for (let index = 0; index < unchecked.length; index += 1) {
        state.set(unchecked[index], results[index] === true);
    }
}

/**
 * Expose a function to the page if it does not exist.
 *
 * Puppeteer keeps exposed bindings across navigations, so each page's
 * inspection/exposure result is cached to avoid redundant CDP round-trips on
 * re-injection.
 *
 * @param {object} page - Puppeteer Page instance
 * @param {string} name
 * @param {Function} fn
 * @returns {Promise<void>}
 */
async function exposeFunctionIfAbsent(page, name, fn) {
    const state = exposureState(page);
    if (state.get(name) === true) return;
    if (state.get(name) !== false) {
        const exists = await page.evaluate((name) => {
            return !!window[name];
        }, name);
        if (exists) {
            state.set(name, true);
            return;
        }
        state.set(name, false);
    }
    try {
        await page.exposeFunction(name, fn);
    } catch (error) {
        state.delete(name);
        throw error;
    }
    state.set(name, true);
}

/**
 * Tells whether an error means the browser binary itself is not usable.
 *
 * @param {Error} error
 * @returns {boolean}
 */
function isMissingBrowserError(error) {
    return Boolean(
        error && error.message && MISSING_BROWSER_MESSAGE.test(error.message),
    );
}

/**
 * Reads Puppeteer's expected executable path without throwing. The path is
 * returned even when the file does not exist, which is how a broken cache is
 * detected before the browser is launched.
 *
 * @param {object} puppeteer - Puppeteer module
 * @returns {string|null}
 */
function readExecutablePath(puppeteer) {
    try {
        return puppeteer.executablePath();
    } catch {
        return null;
    }
}

/**
 * Splits a cached browser path into the pieces needed to repair it, for
 * example `.cache/puppeteer/chrome/win64-146.0.7680.31/chrome-win64/chrome.exe`.
 *
 * @param {string} executablePath
 * @returns {{browser: string, buildId: string, versionDirectory: string, cacheDirectory: string}|null}
 */
function locateBrowserInstall(executablePath) {
    if (!executablePath) return null;

    let directory = path.dirname(executablePath);
    for (;;) {
        const parent = path.dirname(directory);
        if (parent === directory) return null;

        const browser = path.basename(parent);
        if (BROWSER_DIRECTORIES.includes(browser)) {
            const version = VERSION_DIRECTORY.exec(path.basename(directory));
            return {
                browser,
                buildId: version ? version[1] : path.basename(directory),
                versionDirectory: directory,
                cacheDirectory: path.dirname(parent),
            };
        }

        directory = parent;
    }
}

/**
 * Lists browser binaries provided by the operating system in preference order.
 * Chrome builds come first, followed by Chromium, Edge and Brave.
 *
 * @param {object} [options]
 * @param {string} [options.platform]
 * @param {object} [options.env]
 * @returns {string[]}
 */
function listSystemChromeCandidates({
    platform = process.platform,
    env = process.env,
} = {}) {
    const candidates = [];
    const add = (candidate) => {
        if (candidate && !candidates.includes(candidate)) {
            candidates.push(candidate);
        }
    };
    if (env.CHROME_PATH) add(env.CHROME_PATH);
    if (env.CHROME_BIN) add(env.CHROME_BIN);

    if (platform === 'win32') {
        const bases = [
            env.PROGRAMFILES,
            env['PROGRAMFILES(X86)'],
            env.LOCALAPPDATA,
        ].filter(Boolean);
        const browsers = [
            ['Google', 'Chrome', 'Application', 'chrome.exe'],
            ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
            ['Chromium', 'Application', 'chrome.exe'],
            ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
        ];
        for (const segments of browsers) {
            for (const base of bases) {
                add(path.win32.join(base, ...segments));
            }
        }
    } else if (platform === 'darwin') {
        for (const app of [
            'Google Chrome',
            'Chromium',
            'Microsoft Edge',
            'Brave Browser',
        ]) {
            add(
                path.posix.join(
                    '/Applications',
                    `${app}.app`,
                    'Contents',
                    'MacOS',
                    app,
                ),
            );
            if (env.HOME) {
                add(
                    path.posix.join(
                        env.HOME,
                        'Applications',
                        `${app}.app`,
                        'Contents',
                        'MacOS',
                        app,
                    ),
                );
            }
        }
    } else {
        for (const candidate of [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/opt/google/chrome/chrome',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/snap/bin/chromium',
            '/usr/bin/microsoft-edge',
            '/usr/bin/microsoft-edge-stable',
            '/usr/bin/brave-browser',
            '/usr/bin/brave-browser-stable',
            '/usr/bin/brave',
        ]) {
            add(candidate);
        }
    }
    return candidates;
}

/**
 * Returns the path of a browser installation provided by the operating system,
 * if there is one.
 *
 * @param {object} [options]
 * @param {string} [options.platform]
 * @param {object} [options.env]
 * @param {Function} [options.existsSync]
 * @returns {string|null}
 */
function findSystemChrome(options = {}) {
    const {
        platform = process.platform,
        env = process.env,
        existsSync = fs.existsSync,
    } = options;
    return (
        listSystemChromeCandidates({ platform, env }).find((candidate) => {
            try {
                return existsSync(candidate);
            } catch {
                return false;
            }
        }) || null
    );
}

/**
 * Loads the installer that ships with Puppeteer, without adding a dependency.
 *
 * @returns {{install: Function, Browser: object, detectBrowserPlatform: Function}}
 */
function loadBrowserInstaller() {
    const puppeteerDirectory = path.dirname(
        require.resolve('puppeteer/package.json'),
    );
    return require(
        require.resolve('@puppeteer/browsers', { paths: [puppeteerDirectory] }),
    );
}

/**
 * Unpacks a browser archive with the unzipper dependency that ships with this
 * package. Puppeteer's own extractor is skipped on purpose: a partial
 * extraction leaves a directory that makes every later install and launch fail,
 * and the archive itself is usually fine.
 *
 * @param {string} archive
 * @param {string} destination
 * @returns {Promise<void>}
 */
function extractArchive(archive, destination) {
    const unzipper = require('unzipper');

    return new Promise((resolve, reject) => {
        fs.mkdirSync(destination, { recursive: true });
        const extractor = unzipper.Extract({ path: destination });
        extractor.on('close', resolve);
        extractor.on('error', reject);
        fs.createReadStream(archive).on('error', reject).pipe(extractor);
    });
}

/**
 * Restores the executable bits that a zip archive does not carry.
 *
 * @param {string} directory
 */
function makeExecutable(directory) {
    if (process.platform === 'win32') return;

    const pending = [directory];
    while (pending.length) {
        const current = pending.pop();
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) {
                pending.push(fullPath);
                fs.chmodSync(fullPath, 0o755);
            } else if (entry.isFile()) {
                fs.chmodSync(fullPath, 0o755);
            }
        }
    }
}

/**
 * Deletes a partially extracted browser and downloads the exact build Puppeteer
 * expects.
 *
 * @param {object} puppeteer - Puppeteer module
 * @param {object} install - Result of locateBrowserInstall
 * @param {Function} warn
 */
async function reinstallBrowser(puppeteer, install, warn) {
    const {
        install: installBrowser,
        Browser,
        detectBrowserPlatform,
    } = loadBrowserInstaller();
    const browser =
        Browser[
            install.browser === 'chrome-headless-shell'
                ? 'CHROMEHEADLESSSHELL'
                : 'CHROME'
        ];
    const options = {
        browser,
        buildId: install.buildId,
        cacheDir: install.cacheDirectory,
        platform: detectBrowserPlatform(),
        downloadProgressCallback: progressReporter(install.buildId, warn),
    };

    // The installer refuses to continue while the broken directory exists.
    fs.rmSync(install.versionDirectory, { recursive: true, force: true });
    warn(`Downloading Chrome ${install.buildId}. This only happens once.`);

    const archive = await installBrowser({ ...options, unpack: false });
    try {
        await extractArchive(archive, install.versionDirectory);
        makeExecutable(install.versionDirectory);
    } catch (error) {
        warn(
            `Could not unpack the archive (${error.message}). Using Puppeteer's installer instead.`,
        );
        fs.rmSync(install.versionDirectory, { recursive: true, force: true });
        await installBrowser(options);
    }

    const executablePath = readExecutablePath(puppeteer);
    if (!executablePath || !fs.existsSync(executablePath)) {
        throw new Error(
            `Chrome was downloaded, but ${executablePath || 'its executable'} is still missing`,
        );
    }
}

/**
 * Builds a download progress callback that logs at 25% steps.
 *
 * @param {string} buildId
 * @param {Function} warn
 * @returns {Function}
 */
function progressReporter(buildId, warn) {
    let lastPercent = 0;
    return (downloaded, total) => {
        if (!total) return;
        const percent = Math.floor((downloaded / total) * 100);
        if (percent >= lastPercent + 25) {
            lastPercent = percent;
            warn(`Downloaded ${percent}% of Chrome ${buildId}.`);
        }
    };
}

/**
 * Recovers from a missing browser: an already installed Chrome is used when
 * one exists, otherwise the pinned build is downloaded again.
 *
 * @param {object} puppeteer - Puppeteer module
 * @param {string|null} missingExecutable
 * @param {Function} warn
 * @param {Function} locateSystemChrome
 * @returns {Promise<object|null>} launch options to retry with, or null
 */
async function recoverBrowser(
    puppeteer,
    missingExecutable,
    warn,
    locateSystemChrome,
) {
    const where = missingExecutable
        ? ` at ${missingExecutable}`
        : ' in the Puppeteer cache';
    const systemChrome = locateSystemChrome();
    if (systemChrome) {
        warn(
            `Chrome is missing${where}. Falling back to a browser installed on this system: ${systemChrome}`,
        );
        return { executablePath: systemChrome };
    }

    const install = locateBrowserInstall(missingExecutable);
    if (!install) return null;

    warn(`Chrome is missing${where}. Reinstalling build ${install.buildId}.`);
    try {
        await reinstallBrowser(puppeteer, install, warn);
        return {};
    } catch (error) {
        warn(`Could not reinstall Chrome automatically: ${error.message}`);
        return null;
    }
}

const FLOODING_PROTECTION_FLAG = '--disable-ipc-flooding-protection';

function mergeIgnoredDefaultArgs(ignoreDefaultArgs) {
    if (ignoreDefaultArgs === true) return true;
    const ignored = Array.isArray(ignoreDefaultArgs)
        ? [...ignoreDefaultArgs]
        : [];
    if (!ignored.includes(FLOODING_PROTECTION_FLAG)) {
        ignored.push(FLOODING_PROTECTION_FLAG);
    }
    return ignored;
}

/**
 * Launches Puppeteer, repairing an unusable browser cache instead of failing.
 *
 * Recovery only runs when the cached executable is missing, or when Puppeteer
 * reports a missing browser. An explicit `executablePath`, `channel` or
 * `PUPPETEER_EXECUTABLE_PATH` is always respected. Pass
 * `repairMissingBrowser: false` to disable recovery.
 *
 * The launcher ignores Puppeteer's `--disable-ipc-flooding-protection` default
 * flag so Chrome keeps its normal history-state rate limit. Custom
 * `ignoreDefaultArgs` arrays are merged unless `ignoreDefaultArgs` is `true`.
 *
 * @param {object} puppeteer - Puppeteer module
 * @param {object} options - Puppeteer launch options
 * @param {object} [hooks]
 * @param {Function} [hooks.onWarning]
 * @param {Function} [hooks.locateSystemChrome]
 * @returns {Promise<object>} Puppeteer browser
 */
async function launchBrowser(
    puppeteer,
    options,
    { onWarning = console.warn, locateSystemChrome = findSystemChrome } = {},
) {
    const {
        repairMissingBrowser = true,
        ignoreDefaultArgs,
        ...launchOptions
    } = options || {};
    launchOptions.ignoreDefaultArgs =
        mergeIgnoredDefaultArgs(ignoreDefaultArgs);
    const mayRepair =
        Boolean(repairMissingBrowser) &&
        !launchOptions.executablePath &&
        !launchOptions.channel &&
        !process.env.PUPPETEER_EXECUTABLE_PATH;

    if (mayRepair) {
        const missingExecutable = readExecutablePath(puppeteer);
        const install = locateBrowserInstall(missingExecutable);
        // A directory without its executable is an interrupted download. That
        // is repaired before launching, because Puppeteer refuses to reinstall
        // over such a directory. A completely absent build is left to the
        // launch attempt below, which reports the usual error.
        if (
            missingExecutable &&
            install &&
            fs.existsSync(install.versionDirectory) &&
            !fs.existsSync(missingExecutable)
        ) {
            const recovery = await recoverBrowser(
                puppeteer,
                missingExecutable,
                onWarning,
                locateSystemChrome,
            );
            if (recovery) {
                return puppeteer.launch({ ...launchOptions, ...recovery });
            }
        }
    }

    try {
        return await puppeteer.launch(launchOptions);
    } catch (error) {
        if (!mayRepair || !isMissingBrowserError(error)) throw error;

        const recovery = await recoverBrowser(
            puppeteer,
            readExecutablePath(puppeteer),
            onWarning,
            locateSystemChrome,
        );
        if (!recovery) throw error;
        return puppeteer.launch({ ...launchOptions, ...recovery });
    }
}

module.exports = {
    exposeFunctionIfAbsent,
    findSystemChrome,
    isMissingBrowserError,
    launchBrowser,
    listSystemChromeCandidates,
    locateBrowserInstall,
    prefetchExposedFunctions,
};
