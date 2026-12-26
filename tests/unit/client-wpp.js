const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect } = require('chai');

const WAWebJS = require('../../index');
const Client = require('../../src/Client');
const { WppBridge } = require('../../src/util/WppBridge');
const { WppUnavailableError } = require('../../src/core/WppErrors');

const WA_VERSION = '2.3000.1017054665';
const WPP_VERSION = '4.4.3';

async function capture(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('Expected promise to reject');
}

function createWppPage(overrides = {}) {
    const state = {
        exposed: {},
        injected: [],
        calls: [],
        subscriptions: [],
        unsubscriptions: [],
        info: {
            bridgeVersion: 1,
            health: {
                wpp: true,
                ready: true,
                authenticated: true,
                mainLoaded: true,
                online: true,
                url: 'https://web.whatsapp.com/',
            },
            isReady: true,
            version: WPP_VERSION,
            supportedWhatsappWeb: '>=2.2326.10-beta',
            waWebVersion: WA_VERSION,
        },
        ...overrides,
    };

    const page = {
        state,
        async evaluate(fn, ...args) {
            const source = Function.prototype.toString.call(fn);
            if (source.includes('window[name]')) return false;
            if (source.includes('window.Debug?.VERSION')) return WA_VERSION;
            if (source.includes('bundleSource')) {
                state.injected.push(args[0]);
                return undefined;
            }
            if (source.includes('hasSend')) {
                return {
                    present: true,
                    ready: true,
                    version: WPP_VERSION,
                    hasSend: true,
                    expected: args[0],
                };
            }
            if (source.includes('window.__wwjsWppBridge =')) {
                return undefined;
            }
            if (source.includes('bridge.health()')) {
                return state.info;
            }
            if (source.includes('bridge.call')) {
                state.calls.push({ path: args[0], args: args[1] });
                return {
                    ok: true,
                    value: { path: args[0], args: args[1] },
                };
            }
            if (source.includes('bridge.subscribe(')) {
                state.subscriptions.push({ token: args[0], event: args[1] });
                return undefined;
            }
            if (source.includes('bridge.unsubscribeAll(')) {
                return undefined;
            }
            if (source.includes('bridge.unsubscribe(')) {
                state.unsubscriptions.push({
                    token: args[0],
                    event: args[1],
                });
                return undefined;
            }
            return undefined;
        },
        async exposeFunction(name, fn) {
            state.exposed[name] = fn;
        },
    };
    return page;
}

describe('Client.wpp wiring', function () {
    let tmpDirs = [];

    function makeTmpDir(prefix = 'wwnext-client-wpp-') {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
        tmpDirs.push(dir);
        return dir;
    }

    afterEach(function () {
        for (const dir of tmpDirs) {
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch (ignoredError) {
                // Best-effort cleanup.
            }
        }
        tmpDirs = [];
    });

    it('exposes a facade and alias that are unavailable by default', async function () {
        const client = new Client();

        expect(client._wppBridge).to.be.instanceOf(WppBridge);
        expect(client.wpp).to.be.a('function');
        expect(client.wppConnect).to.equal(client.wpp);
        expect(client.options.wpp).to.deep.equal({
            enabled: false,
            version: null,
            delegate: 'off',
        });
        expect(client.wpp.isAvailable).to.equal(false);
        expect(client.wpp.isReady).to.equal(false);
        expect(client.wpp.version).to.equal(null);
        expect(client.wpp.supportedWhatsappWeb).to.equal(null);
        expect(client.wpp.waWebVersion).to.equal(null);

        const error = await capture(client.wpp.chat.sendTextMessage('c', 'hi'));
        expect(error).to.be.instanceOf(WAWebJS.WppUnavailableError);
        expect(error.code).to.equal('WPP_UNAVAILABLE');

        const result = await client._loadWppEngine();
        expect(result).to.deep.equal({
            available: false,
            version: null,
            waVersion: null,
            reason: 'disabled',
        });
        expect(client._wppBridge.unavailableReason).to.equal('disabled');
    });

    it('exports the facade error classes from the package root', function () {
        expect(WAWebJS.WppError).to.be.a('function');
        expect(WAWebJS.WppUnavailableError).to.be.a('function');
        expect(WAWebJS.WppVersionMismatchError).to.be.a('function');
        expect(WAWebJS.WppBridgeError).to.be.a('function');
        expect(WAWebJS.WppSerializationError).to.be.a('function');
        expect(WAWebJS.redactIdentifiers).to.be.a('function');
        expect(WAWebJS.WppUnavailableError).to.equal(WppUnavailableError);
    });

    it('loads the vendored engine when opted in, attaches the bridge and routes calls', async function () {
        const page = createWppPage();
        const client = new Client({
            wpp: {
                enabled: true,
                cacheDir: makeTmpDir(),
                offline: true,
                allowReload: false,
                timeoutMs: 100,
            },
        });
        client.pupPage = page;

        const result = await client._loadWppEngine();

        expect(result).to.deep.equal({
            available: true,
            version: WPP_VERSION,
            waVersion: WA_VERSION,
            source: 'vendor',
        });
        expect(page.state.injected).to.have.length(1);
        expect(page.state.exposed).to.have.property('__wwjsWppEmit');
        expect(client._wppBridge.isAvailable()).to.equal(true);
        expect(client._wppBridge.unavailableReason).to.equal(null);
        expect(client.wpp.isAvailable).to.equal(true);
        expect(client.wpp.isReady).to.equal(true);
        expect(client.wpp.version).to.equal(WPP_VERSION);
        expect(client.wpp.supportedWhatsappWeb).to.equal('>=2.2326.10-beta');
        expect(client.wpp.waWebVersion).to.equal(WA_VERSION);
        expect(client._core.snapshot()).to.include({
            injected: true,
            wppVersion: WPP_VERSION,
            waVersion: WA_VERSION,
        });

        const value = await client.wpp.chat.sendTextMessage('c', 'hi');
        expect(value).to.deep.equal({
            path: ['chat', 'sendTextMessage'],
            args: ['c', 'hi'],
        });
        expect(page.state.calls).to.deep.equal([
            {
                path: ['chat', 'sendTextMessage'],
                args: ['c', 'hi'],
            },
        ]);
        expect(client.wpp.version).to.equal(WPP_VERSION);
    });

    it('routes facade calls through the client ActionQueue', async function () {
        const page = createWppPage();
        const client = new Client({
            wpp: {
                enabled: true,
                cacheDir: makeTmpDir(),
                offline: true,
                allowReload: false,
                timeoutMs: 100,
            },
        });
        client.pupPage = page;
        await client._loadWppEngine();

        let runs = 0;
        const originalRun = client._core.actions.run.bind(client._core.actions);
        client._core.actions.run = (task, options) => {
            runs += 1;
            return originalRun(task, options);
        };

        const value = await client.wpp.chat.sendTextMessage('c', 'queued');
        expect(value).to.deep.equal({
            path: ['chat', 'sendTextMessage'],
            args: ['c', 'queued'],
        });
        expect(runs).to.equal(1);
    });

    it('keeps wwebjs working when the page bridge fails to attach', async function () {
        const page = createWppPage();
        page.state.info = {
            bridgeVersion: 1,
            health: { wpp: false },
            isReady: false,
            version: null,
            supportedWhatsappWeb: null,
            waWebVersion: null,
        };
        const client = new Client({
            wpp: {
                enabled: true,
                cacheDir: makeTmpDir(),
                offline: true,
                allowReload: false,
                timeoutMs: 100,
            },
        });
        client.pupPage = page;

        const result = await client._loadWppEngine();

        expect(result.available).to.equal(false);
        expect(result.reason).to.equal('page-bridge-missing');
        expect(client._wppBridge.isAvailable()).to.equal(false);
        expect(client.wpp.isAvailable).to.equal(false);
        expect(client.wpp.version).to.equal(null);
        expect(client._wppBridge.unavailableReason).to.equal(
            'page-bridge-missing',
        );
    });

    it('contains unexpected loader failures', async function () {
        const page = createWppPage();
        const client = new Client({
            wpp: {
                enabled: true,
                cacheDir: makeTmpDir(),
                offline: true,
                allowReload: false,
                timeoutMs: 100,
            },
        });
        client.pupPage = page;
        client._wppBridge.attachPage = async () => {
            throw new Error('attach exploded');
        };

        const result = await client._loadWppEngine();

        expect(result).to.deep.equal({
            available: false,
            version: null,
            waVersion: null,
            reason: 'loader-error',
        });
        expect(client.wpp.isAvailable).to.equal(false);
        expect(client._wppBridge.unavailableReason).to.equal('loader-error');
    });

    it('bumps the bridge generation at initialize start', async function () {
        const client = new Client();
        client.authStrategy.beforeBrowserInitialized = async () => {
            throw new Error('stop before browser');
        };

        let error;
        try {
            await client.initialize();
        } catch (err) {
            error = err;
        }

        expect(error).to.be.an('error');
        expect(client._wppBridge.generation).to.equal(1);
    });

    it('disposes the bridge on destroy', async function () {
        const client = new Client();
        const page = createWppPage();
        client.pupPage = page;
        client.options.wpp = {
            ...client.options.wpp,
            enabled: true,
            cacheDir: makeTmpDir(),
            offline: true,
            allowReload: false,
            timeoutMs: 100,
        };

        await client._loadWppEngine();
        expect(client._wppBridge.isAvailable()).to.equal(true);
        client._wppBridge.subscribe('token-1', 'message', () => {});

        await client.destroy();

        expect(client._wppBridge.isAvailable()).to.equal(false);
        expect(client._wppBridge.unavailableReason).to.equal('disposed');
        expect(client.wpp.isAvailable).to.equal(false);
        expect(client._core.status).to.equal('destroyed');
    });
});
