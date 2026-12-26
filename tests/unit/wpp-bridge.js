const { expect } = require('chai');

const {
    WppBridgeError,
    WppUnavailableError,
} = require('../../src/core/WppErrors');
const { WppBridge, EMPTY_SNAPSHOT } = require('../../src/util/WppBridge');
const { LoadWppBridge } = require('../../src/util/Injected/WppBridge');

async function capture(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('Expected promise to reject');
}

function captureSync(fn) {
    try {
        fn();
    } catch (error) {
        return error;
    }
    throw new Error('Expected function to throw');
}

function createBridgePage(overrides = {}) {
    const state = {
        exposed: {},
        installed: false,
        subscriptions: [],
        unsubscriptions: [],
        detached: [],
        calls: [],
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
            version: '4.4.3',
            supportedWhatsappWeb: '>=2.2326.10-beta',
            waWebVersion: '2.3000.1017054665',
        },
        callResult: null,
        callError: null,
        infoError: null,
        subscribeError: null,
        ...overrides,
    };

    const page = {
        state,
        async evaluate(fn, ...args) {
            const source = Function.prototype.toString.call(fn);
            if (source.includes('window[name]')) return false;
            if (source.includes('window.__wwjsWppBridge =')) {
                state.installed = true;
                return undefined;
            }
            if (source.includes('bridge.health()')) {
                if (state.infoError) throw new Error(state.infoError);
                return state.info;
            }
            if (source.includes('bridge.call')) {
                state.calls.push({ path: args[0], args: args[1] });
                if (state.callError) throw new Error(state.callError);
                if (state.callResult !== null) return state.callResult;
                return { ok: true, value: { path: args[0], args: args[1] } };
            }
            if (source.includes('bridge.subscribe(')) {
                if (state.subscribeError) throw new Error(state.subscribeError);
                state.subscriptions.push({ token: args[0], event: args[1] });
                return undefined;
            }
            if (source.includes('bridge.unsubscribeAll(')) {
                state.detached.push(args[0]);
                return undefined;
            }
            if (source.includes('bridge.unsubscribe(')) {
                state.unsubscriptions.push({ token: args[0], event: args[1] });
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

describe('wa-js bridge', function () {
    describe('WppBridge (Node)', function () {
        it('starts unavailable with an empty snapshot', async function () {
            const bridge = new WppBridge(null);

            expect(bridge.isAvailable()).to.equal(false);
            expect(bridge.snapshot()).to.deep.equal(EMPTY_SNAPSHOT);
            expect(bridge.generation).to.equal(0);
            expect(bridge.unavailableReason).to.equal('not-initialized');

            const callError = await capture(bridge.call(['chat'], []));
            expect(callError).to.be.instanceOf(WppUnavailableError);

            const subscribeError = captureSync(() =>
                bridge.subscribe('token-1', 'message', () => {}),
            );
            expect(subscribeError).to.be.instanceOf(WppUnavailableError);
        });

        it('rejects attachPage without a usable page', async function () {
            const bridge = new WppBridge();
            const result = await bridge.attachPage(null);

            expect(result).to.deep.equal({
                available: false,
                reason: 'no-page',
            });
            expect(bridge.isAvailable()).to.equal(false);
        });

        it('installs the page bridge, exposes the emit callback and caches the snapshot', async function () {
            const page = createBridgePage();
            const bridge = new WppBridge();

            const result = await bridge.attachPage(page);

            expect(result.available).to.equal(true);
            expect(result.health.wpp).to.equal(true);
            expect(page.state.installed).to.equal(true);
            expect(page.state.exposed).to.have.property('__wwjsWppEmit');
            expect(bridge.isAvailable()).to.equal(true);
            expect(bridge.generation).to.equal(1);
            expect(bridge.unavailableReason).to.equal(null);
            expect(bridge.snapshot()).to.deep.equal({
                isReady: true,
                version: '4.4.3',
                supportedWhatsappWeb: '>=2.2326.10-beta',
                waWebVersion: '2.3000.1017054665',
            });
        });

        it('reports attach failures when the page bridge is missing or evaluate throws', async function () {
            const missing = createBridgePage();
            missing.state.info.health.wpp = false;
            const missingBridge = new WppBridge();
            expect(await missingBridge.attachPage(missing)).to.deep.equal({
                available: false,
                reason: 'page-bridge-missing',
            });

            const broken = createBridgePage({ infoError: 'navigation' });
            const brokenBridge = new WppBridge();
            expect(await brokenBridge.attachPage(broken)).to.deep.equal({
                available: false,
                reason: 'bridge-install-failed',
            });
            expect(brokenBridge.isAvailable()).to.equal(false);
            expect(brokenBridge.snapshot()).to.deep.equal(EMPTY_SNAPSHOT);
        });

        describe('call()', function () {
            it('validates paths and argument arrays before touching the page', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                for (const path of [
                    [],
                    ['__proto__'],
                    ['constructor'],
                    ['bad-segment'],
                    ['a', 'b', 'c', 'd', 'e'],
                    'chat.sendTextMessage',
                ]) {
                    const error = await capture(bridge.call(path, []));
                    expect(error).to.be.instanceOf(WppBridgeError);
                    expect(error.code).to.equal('WPP_INVALID_PATH');
                }

                const argsError = await capture(
                    bridge.call(['chat', 'sendTextMessage'], 'not-an-array'),
                );
                expect(argsError).to.be.instanceOf(WppBridgeError);
                expect(argsError.code).to.equal('WPP_INVALID_ARGS');
                expect(page.state.calls).to.have.length(0);
            });

            it('forwards valid calls and returns the serialized value', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                const value = await bridge.call(
                    ['chat', 'sendTextMessage'],
                    ['chat-id', 'hello'],
                );

                expect(page.state.calls).to.deep.equal([
                    {
                        path: ['chat', 'sendTextMessage'],
                        args: ['chat-id', 'hello'],
                    },
                ]);
                expect(value).to.deep.equal({
                    path: ['chat', 'sendTextMessage'],
                    args: ['chat-id', 'hello'],
                });
            });

            it('maps page bridge errors to typed Node errors', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                page.state.callResult = {
                    ok: false,
                    error: {
                        name: 'WppUnavailableError',
                        message: 'engine gone',
                    },
                };
                const unavailable = await capture(bridge.call(['chat'], []));
                expect(unavailable).to.be.instanceOf(WppUnavailableError);
                expect(unavailable.message).to.equal('engine gone');

                page.state.callResult = {
                    ok: false,
                    error: { name: 'WppBridgeError', message: 'missing path' },
                };
                const targetError = await capture(bridge.call(['chat'], []));
                expect(targetError).to.be.instanceOf(WppBridgeError);
                expect(targetError.code).to.equal('WPP_BRIDGE');

                page.state.callResult = {
                    ok: false,
                    error: { name: 'TypeError', message: 'bad input' },
                };
                const otherError = await capture(bridge.call(['chat'], []));
                expect(otherError).to.be.instanceOf(WppBridgeError);
                expect(otherError.code).to.equal('WPP_CALL_FAILED');
                expect(otherError.message).to.equal('bad input');

                page.state.callResult = 'not-an-object';
                const invalid = await capture(bridge.call(['chat'], []));
                expect(invalid).to.be.instanceOf(WppBridgeError);

                page.state.callResult = null;
                page.state.callError = 'page crashed';
                const crashed = await capture(bridge.call(['chat'], []));
                expect(crashed).to.be.instanceOf(WppBridgeError);
                expect(crashed.message).to.include('page crashed');
            });

            it('rejects calls when the bridge becomes unavailable', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);
                bridge.beginGeneration();

                const error = await capture(bridge.call(['chat'], []));
                expect(error).to.be.instanceOf(WppUnavailableError);
                expect(page.state.calls).to.have.length(0);
            });
        });

        describe('subscriptions', function () {
            it('forwards subscriptions, dispatches emitted payloads and cleans up', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                const received = [];
                const handler = (payload) => received.push(payload);
                bridge.subscribe('token-1', 'chat.new_message', handler);
                bridge.subscribe('token-1', 'chat.new_message', handler);

                expect(page.state.subscriptions).to.deep.equal([
                    { token: 'token-1', event: 'chat.new_message' },
                ]);

                const emit = page.state.exposed.__wwjsWppEmit;
                expect(
                    emit('token-1', 'chat.new_message', { id: 'm-1' }),
                ).to.equal(true);
                expect(
                    emit('other-token', 'chat.new_message', { id: 'm-2' }),
                ).to.equal(false);
                expect(received).to.deep.equal([{ id: 'm-1' }]);

                const throwing = () => {
                    throw new Error('listener boom');
                };
                bridge.subscribe('token-1', 'message', throwing);
                expect(emit('token-1', 'message', { ok: true })).to.equal(true);

                bridge.unsubscribe('token-1', 'chat.new_message', handler);
                expect(page.state.unsubscriptions).to.deep.equal([
                    { token: 'token-1', event: 'chat.new_message' },
                ]);
                expect(
                    emit('token-1', 'chat.new_message', { id: 'm-3' }),
                ).to.equal(false);
                expect(received).to.deep.equal([{ id: 'm-1' }]);
            });

            it('validates subscription arguments', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                const badToken = captureSync(() =>
                    bridge.subscribe('bad token!', 'message', () => {}),
                );
                expect(badToken).to.be.instanceOf(WppBridgeError);
                expect(badToken.code).to.equal('WPP_INVALID_SUBSCRIPTION');

                const badEvent = captureSync(() =>
                    bridge.subscribe('token-1', 'bad event!', () => {}),
                );
                expect(badEvent).to.be.instanceOf(WppBridgeError);
                expect(badEvent.code).to.equal('WPP_INVALID_SUBSCRIPTION');

                const badHandler = captureSync(() =>
                    bridge.subscribe('token-1', 'message', 'nope'),
                );
                expect(badHandler).to.be.instanceOf(WppBridgeError);
                expect(badHandler.code).to.equal('WPP_INVALID_HANDLER');
            });

            it('drops subscriptions on beginGeneration and detaches them on dispose', async function () {
                const page = createBridgePage();
                const bridge = new WppBridge();
                await bridge.attachPage(page);

                const handler = () => {};
                bridge.subscribe('token-1', 'chat.new_message', handler);
                bridge.subscribe('token-1', 'message', handler);

                bridge.beginGeneration();
                expect(bridge.isAvailable()).to.equal(false);
                expect(bridge.generation).to.equal(2);
                expect(
                    page.state.exposed.__wwjsWppEmit('token-1', 'message', {}),
                ).to.equal(false);

                await bridge.attachPage(page);
                bridge.subscribe('token-2', 'chat.new_message', handler);
                bridge.subscribe('token-2', 'message', handler);
                await bridge.dispose();

                expect(bridge.isAvailable()).to.equal(false);
                expect(bridge.unavailableReason).to.equal('disposed');
                expect(page.state.detached).to.deep.equal([['token-2']]);
            });
        });

        it('refreshes the cached snapshot and detects a vanished page bridge', async function () {
            const page = createBridgePage();
            const bridge = new WppBridge();
            await bridge.attachPage(page);

            page.state.info.version = '4.4.4';
            page.state.info.isReady = false;
            expect(await bridge.refreshSnapshot()).to.deep.equal({
                isReady: false,
                version: '4.4.4',
                supportedWhatsappWeb: '>=2.2326.10-beta',
                waWebVersion: '2.3000.1017054665',
            });

            page.state.info.health.wpp = false;
            expect(await bridge.refreshSnapshot()).to.equal(null);
            expect(bridge.isAvailable()).to.equal(false);
            expect(bridge.unavailableReason).to.equal('page-bridge-missing');
        });
    });

    describe('LoadWppBridge (page)', function () {
        let previousWindow;

        beforeEach(function () {
            previousWindow = global.window;
        });

        afterEach(function () {
            if (previousWindow === undefined) {
                delete global.window;
            } else {
                global.window = previousWindow;
            }
        });

        function createWpp(overrides = {}) {
            const listeners = new Map();
            return {
                version: '4.4.3',
                supportedWhatsappWeb: '>=2.2326.10-beta',
                isReady: true,
                conn: {
                    isAuthenticated: () => true,
                    isMainLoaded: true,
                    isOnline: () => false,
                },
                chat: {
                    async sendTextMessage(chatId, text) {
                        return { ok: true, chatId, text };
                    },
                },
                listeners,
                on(event, handler) {
                    listeners.set(event, handler);
                },
                off(event, handler) {
                    if (listeners.get(event) === handler)
                        listeners.delete(event);
                },
                ...overrides,
            };
        }

        function createWindow(wpp = createWpp()) {
            const emitted = [];
            return {
                WPP: wpp,
                location: {
                    origin: 'https://web.whatsapp.com',
                    pathname: '/',
                },
                emitted,
                async __wwjsWppEmit(token, event, payload) {
                    emitted.push({ token, event, payload });
                    return true;
                },
            };
        }

        function install(windowObject) {
            global.window = windowObject;
            LoadWppBridge();
            return windowObject.__wwjsWppBridge;
        }

        async function flush() {
            await new Promise((resolve) => setImmediate(resolve));
        }

        it('installs version 1 idempotently and reports booleans-only health', function () {
            const windowObject = createWindow();
            const bridge = install(windowObject);
            const second = install(windowObject);

            expect(bridge.version).to.equal(1);
            expect(second).to.equal(bridge);
            expect(bridge.health()).to.deep.equal({
                wpp: true,
                ready: true,
                authenticated: true,
                mainLoaded: true,
                online: false,
                url: 'https://web.whatsapp.com/',
            });

            windowObject.WPP = undefined;
            expect(bridge.health()).to.deep.equal({
                wpp: false,
                ready: false,
                authenticated: false,
                mainLoaded: false,
                online: false,
                url: 'https://web.whatsapp.com/',
            });
        });

        it('resolves WPP calls and serializes results', async function () {
            const wpp = createWpp();
            const circular = { name: 'loop' };
            circular.self = circular;
            wpp.chat.toJson = () => ({ toJSON: () => ({ id: 1 }) });
            wpp.chat.serialized = () => ({ _serialized: 'serialized-id' });
            wpp.chat.dollar = () => ({ $1: 'dollar-id' });
            wpp.chat.collections = () => ({
                map: new Map([['a', 1]]),
                set: new Set([1, 2]),
                big: 10n,
                circular,
            });
            const windowObject = createWindow(wpp);
            const bridge = install(windowObject);

            expect(
                await bridge.call(
                    ['chat', 'sendTextMessage'],
                    ['chat-id', 'hi'],
                ),
            ).to.deep.equal({
                ok: true,
                value: { ok: true, chatId: 'chat-id', text: 'hi' },
            });
            expect(await bridge.call(['chat', 'toJson'], [])).to.deep.equal({
                ok: true,
                value: { id: 1 },
            });
            expect(await bridge.call(['chat', 'serialized'], [])).to.deep.equal(
                {
                    ok: true,
                    value: 'serialized-id',
                },
            );
            expect(await bridge.call(['chat', 'dollar'], [])).to.deep.equal({
                ok: true,
                value: 'dollar-id',
            });
            expect(
                await bridge.call(['chat', 'collections'], []),
            ).to.deep.equal({
                ok: true,
                value: {
                    map: { a: 1 },
                    set: [1, 2],
                    big: '10',
                    circular: { name: 'loop', self: '[circular]' },
                },
            });
            expect(await bridge.call(['version'], [])).to.deep.equal({
                ok: true,
                value: '4.4.3',
            });
        });

        it('returns typed error results for blocked paths, missing targets and invalid args', async function () {
            const windowObject = createWindow();
            const bridge = install(windowObject);

            const blocked = await bridge.call(['__proto__'], []);
            expect(blocked.ok).to.equal(false);
            expect(blocked.error.message).to.include('Invalid or blocked');

            const deep = await bridge.call(['a', 'b', 'c', 'd', 'e'], []);
            expect(deep.ok).to.equal(false);

            const missing = await bridge.call(['chat', 'missing'], []);
            expect(missing.ok).to.equal(false);
            expect(missing.error.name).to.equal('WppBridgeError');
            expect(missing.error.message).to.include('not found');

            const notCallable = await bridge.call(['chat'], ['arg']);
            expect(notCallable.ok).to.equal(false);
            expect(notCallable.error.message).to.include('not callable');

            const functionArg = await bridge.call(
                ['chat', 'sendTextMessage'],
                [() => {}],
            );
            expect(functionArg.ok).to.equal(false);
            expect(functionArg.error.message).to.include('unsupported type');

            const circular = {};
            circular.self = circular;
            const circularArg = await bridge.call(
                ['chat', 'sendTextMessage'],
                [circular],
            );
            expect(circularArg.ok).to.equal(false);
            expect(circularArg.error.message).to.include('circular');

            const huge = await bridge.call(
                ['chat', 'sendTextMessage'],
                ['x'.repeat(1024 * 1024 + 16)],
            );
            expect(huge.ok).to.equal(false);
            expect(huge.error.message).to.include('1 MB');

            const notArray = await bridge.call(
                ['chat', 'sendTextMessage'],
                'nope',
            );
            expect(notArray.ok).to.equal(false);

            const throwing = createWpp({
                chat: {
                    boom() {
                        throw new Error('internal failure');
                    },
                },
            });
            const throwingWindow = createWindow(throwing);
            const throwingBridge = install(throwingWindow);
            const thrown = await throwingBridge.call(['chat', 'boom'], []);
            expect(thrown).to.deep.equal({
                ok: false,
                error: { name: 'Error', message: 'internal failure' },
            });

            throwingWindow.WPP = undefined;
            const noRoot = await throwingBridge.call(['chat'], []);
            expect(noRoot.ok).to.equal(false);
            expect(noRoot.error.name).to.equal('WppUnavailableError');
        });

        it('subscribes, forwards serialized payloads, caps events at 50 and unsubscribes', async function () {
            const wpp = createWpp();
            const windowObject = createWindow(wpp);
            const bridge = install(windowObject);

            bridge.subscribe('token-1', 'message');
            const listener = wpp.listeners.get('message');
            expect(typeof listener).to.equal('function');

            listener({ id: 'm-1', body: 'hello' });
            await flush();
            expect(windowObject.emitted).to.deep.equal([
                {
                    token: 'token-1',
                    event: 'message',
                    payload: { id: 'm-1', body: 'hello' },
                },
            ]);

            bridge.subscribe('token-1', 'message');
            expect(wpp.listeners.get('message')).to.equal(listener);

            bridge.unsubscribe('token-1', 'message');
            expect(wpp.listeners.has('message')).to.equal(false);
            expect(windowObject.emitted).to.have.length(1);
            for (let i = 0; i < 50; i++) {
                bridge.subscribe('token-2', `event.${i}`);
            }
            expect(() => bridge.subscribe('token-2', 'event.50')).to.throw(
                /limit of 50/,
            );

            bridge.unsubscribeAll('token-2');
            for (let i = 0; i < 50; i++) {
                expect(wpp.listeners.has(`event.${i}`)).to.equal(false);
            }
            expect(() => bridge.subscribe('bad token!', 'message')).to.throw();
            expect(() => bridge.subscribe('token-3', 'bad event!')).to.throw();
            expect(() => bridge.subscribe('', 'message')).to.throw();

            windowObject.WPP = {};
            expect(() => bridge.subscribe('token-4', 'message')).to.throw(
                /WPP.on is not available/,
            );
        });
    });
});
