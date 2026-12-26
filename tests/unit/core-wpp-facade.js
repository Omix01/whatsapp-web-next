const { expect } = require('chai');

const {
    WppBridgeError,
    WppSerializationError,
    WppUnavailableError,
    WppVersionMismatchError,
} = require('../../src/core/WppErrors');
const {
    createWppFacade,
    MAX_PATH_DEPTH,
    MAX_PAYLOAD_BYTES,
} = require('../../src/core/WppFacade');
const { ActionQueue } = require('../../src/core/ActionQueue');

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

function createBridge(overrides = {}) {
    const calls = [];
    const subscriptions = [];
    const unsubscriptions = [];
    const bridge = {
        available: true,
        snapshotValue: {
            isReady: true,
            version: '4.8.6',
            supportedWhatsappWeb: '>= 2.3000.1038792969-alpha',
            waWebVersion: '2.3000.1038792969',
        },
        isAvailable() {
            return this.available;
        },
        snapshot() {
            return this.snapshotValue;
        },
        async call(pathSegments, args) {
            calls.push({ path: pathSegments, args });
            return { ok: true, path: pathSegments, args };
        },
        subscribe(token, event, handler) {
            subscriptions.push({ token, event, handler });
        },
        unsubscribe(token, event, handler) {
            unsubscriptions.push({ token, event, handler });
        },
        ...overrides,
    };
    return { bridge, calls, subscriptions, unsubscriptions };
}

describe('core WppFacade', function () {
    describe('without an available engine', function () {
        it('exposes safe scalar defaults and rejects calls with WppUnavailableError', async function () {
            const wpp = createWppFacade({});

            expect(wpp.isAvailable).to.equal(false);
            expect(wpp.isReady).to.equal(false);
            expect(wpp.version).to.equal(null);
            expect(wpp.supportedWhatsappWeb).to.equal(null);
            expect(wpp.waWebVersion).to.equal(null);
            expect(wpp.conn.isReady).to.equal(false);
            expect(wpp.then).to.equal(undefined);
            expect(wpp.toJSON).to.equal(undefined);

            const error = await capture(
                wpp.chat.sendTextMessage('chat-id', 'hello'),
            );
            expect(error).to.be.instanceOf(WppUnavailableError);
            expect(error.code).to.equal('WPP_UNAVAILABLE');

            const syncError = captureSync(() =>
                wpp.on('chat.new_message', () => {}),
            );
            expect(syncError).to.be.instanceOf(WppUnavailableError);
        });

        it('treats a throwing isAvailable probe as unavailable', async function () {
            const client = {
                _wppBridge: {
                    isAvailable() {
                        throw new Error('probe failed');
                    },
                },
            };
            const wpp = createWppFacade(client);

            expect(wpp.isAvailable).to.equal(false);
            const error = await capture(wpp.chat.sendTextMessage('x'));
            expect(error).to.be.instanceOf(WppUnavailableError);
        });

        it('rejects waitFor when the engine is unavailable', async function () {
            const wpp = createWppFacade({});

            const error = await capture(wpp.waitFor('chat.new_message', 10));

            expect(error).to.be.instanceOf(WppUnavailableError);
        });
    });

    describe('with an available engine', function () {
        it('reads and sanitizes snapshot scalars', function () {
            const { bridge } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });

            expect(wpp.isAvailable).to.equal(true);
            expect(wpp.isReady).to.equal(true);
            expect(wpp.version).to.equal('4.8.6');
            expect(wpp.supportedWhatsappWeb).to.equal(
                '>= 2.3000.1038792969-alpha',
            );
            expect(wpp.waWebVersion).to.equal('2.3000.1038792969');
            expect(wpp.conn.isReady).to.equal(true);
        });

        it('drops malformed snapshot values and survives snapshot errors', function () {
            const { bridge } = createBridge({
                snapshotValue: {
                    isReady: 'yes',
                    version: 123,
                    supportedWhatsappWeb: 'x'.repeat(200),
                    waWebVersion: '2.3000.1',
                },
            });
            const wpp = createWppFacade({ _wppBridge: bridge });

            expect(wpp.isReady).to.equal(false);
            expect(wpp.version).to.equal(null);
            expect(wpp.supportedWhatsappWeb).to.equal(null);
            expect(wpp.waWebVersion).to.equal('2.3000.1');

            const { bridge: throwingBridge } = createBridge({
                snapshot() {
                    throw new Error('snapshot failed');
                },
            });
            const broken = createWppFacade({ _wppBridge: throwingBridge });
            expect(broken.isReady).to.equal(false);
            expect(broken.version).to.equal(null);
            expect(broken.waWebVersion).to.equal(null);
        });

        it('forwards namespaced calls and root call() to the bridge', async function () {
            const { bridge, calls } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });

            const result = await wpp.chat.sendTextMessage('chat-id', 'hello', {
                quoted: false,
            });
            expect(result).to.deep.equal({
                ok: true,
                path: ['chat', 'sendTextMessage'],
                args: ['chat-id', 'hello', { quoted: false }],
            });

            await wpp.chat.sendText('chat-id', 'aliased');
            expect(calls[1].path).to.deep.equal(['chat', 'sendTextMessage']);

            await wpp.call('conn.getMyUserId');
            expect(calls[2]).to.deep.equal({
                path: ['conn', 'getMyUserId'],
                args: [],
            });

            const maxDepthPath = 'a.b.c.d';
            await wpp.call(maxDepthPath);
            expect(calls[3].path).to.deep.equal(['a', 'b', 'c', 'd']);
            expect(MAX_PATH_DEPTH).to.equal(4);
        });

        it('serializes JSON-compatible arguments through a round trip', async function () {
            const { bridge, calls } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });

            await wpp.chat.sendTextMessage('chat-id', {
                nested: [1, 'a', null],
                when: new Date('2026-01-01T00:00:00.000Z'),
            });

            expect(calls[0].args[1]).to.deep.equal({
                nested: [1, 'a', null],
                when: '2026-01-01T00:00:00.000Z',
            });
        });

        it('rejects invalid, blocked or too-deep bridge paths', async function () {
            const { bridge, calls } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });
            const attempts = [
                () => wpp.call(''),
                () => wpp.call(123),
                () => wpp.call('a.b.c.d.e'),
                () => wpp.call('__proto__.polluted'),
                () => wpp.call('chat.constructor'),
                () => wpp.call('prototype.x'),
                () => wpp.call('chat..send'),
                () => wpp.chat['send-message']('x'),
                () => wpp(),
            ];

            for (const attempt of attempts) {
                const error = await capture(attempt());
                expect(error).to.be.instanceOf(WppBridgeError);
                expect(error.code).to.equal('WPP_INVALID_PATH');
            }
            expect(calls).to.have.length(0);
        });

        it('rejects non-serializable arguments and oversized payloads', async function () {
            const { bridge, calls } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });
            const circular = {};
            circular.self = circular;
            const badArguments = [() => {}, Symbol('token'), 10n, circular];

            for (const bad of badArguments) {
                const error = await capture(
                    wpp.chat.sendTextMessage('chat-id', bad),
                );
                expect(error).to.be.instanceOf(WppSerializationError);
                expect(error.code).to.equal('WPP_SERIALIZATION');
                expect(error.message).to.contain('args[1]');
            }

            let deep = {};
            for (let i = 0; i < 25; i++) deep = { next: deep };
            const depthError = await capture(
                wpp.chat.sendTextMessage('chat-id', deep),
            );
            expect(depthError).to.be.instanceOf(WppSerializationError);
            expect(depthError.message).to.contain('depth');

            const oversized = 'x'.repeat(MAX_PAYLOAD_BYTES + 10);
            const sizeError = await capture(
                wpp.chat.sendTextMessage(oversized),
            );
            expect(sizeError).to.be.instanceOf(WppSerializationError);
            expect(sizeError.message).to.contain('1 MB');
            expect(calls).to.have.length(0);
        });

        it('preserves typed bridge errors and redacts generic ones', async function () {
            const original = new WppVersionMismatchError('outside range', {
                supportedRange: '>= 2.3000.1038792969-alpha',
                detectedVersion: '2.3000.1017054665',
            });
            const { bridge: typedBridge } = createBridge({
                async call() {
                    throw original;
                },
            });
            const typedWpp = createWppFacade({ _wppBridge: typedBridge });
            expect(await capture(typedWpp.chat.sendTextMessage('x'))).to.equal(
                original,
            );

            const cause = new Error('raw');
            const { bridge: genericBridge } = createBridge({
                async call() {
                    throw cause;
                },
            });
            const genericWpp = createWppFacade({
                _wppBridge: genericBridge,
            });
            const wrapped = await capture(genericWpp.chat.sendTextMessage('x'));
            expect(wrapped).to.be.instanceOf(WppBridgeError);
            expect(wrapped.code).to.equal('WPP_BRIDGE');
            expect(wrapped.message).to.contain('WPP bridge call failed');
            expect(wrapped.cause).to.equal(cause);

            const redacting = createBridge({
                async call() {
                    throw new Error('failed for 5511999999999@c.us');
                },
            });
            const redactingWpp = createWppFacade({
                _wppBridge: redacting.bridge,
            });
            const redacted = await capture(
                redactingWpp.chat.sendTextMessage('x'),
            );
            expect(redacted.message).to.contain('[redacted-id]');
            expect(redacted.message).to.not.contain('5511999999999');
        });

        it('reports a bridge without call() or subscribe()', async function () {
            const { bridge } = createBridge({
                call: undefined,
                subscribe: undefined,
            });
            const wpp = createWppFacade({ _wppBridge: bridge });

            const callError = await capture(wpp.chat.sendTextMessage('x'));
            expect(callError).to.be.instanceOf(WppBridgeError);
            expect(callError.message).to.contain('call()');

            const onError = captureSync(() =>
                wpp.on('chat.new_message', () => {}),
            );
            expect(onError).to.be.instanceOf(WppBridgeError);
            expect(onError.message).to.contain('subscribe()');
        });

        it('serializes calls through client._core.actions when present', async function () {
            let releaseFirst;
            let active = 0;
            let maxActive = 0;
            const order = [];
            const { bridge } = createBridge({
                async call(path) {
                    active += 1;
                    maxActive = Math.max(maxActive, active);
                    order.push(`start:${path.join('.')}`);
                    if (path[0] === 'first') {
                        await new Promise((resolve) => {
                            releaseFirst = resolve;
                        });
                    }
                    active -= 1;
                    order.push(`end:${path.join('.')}`);
                    return path.join('.');
                },
            });
            const queue = new ActionQueue();
            const wpp = createWppFacade({
                _wppBridge: bridge,
                _core: { actions: queue },
            });

            const first = wpp.call('first.op');
            const second = wpp.call('second.op');
            await Promise.resolve();

            expect(queue.activeCount).to.equal(1);
            expect(queue.pendingCount).to.equal(1);
            expect(order).to.deep.equal(['start:first.op']);

            releaseFirst();
            expect(await first).to.equal('first.op');
            expect(await second).to.equal('second.op');
            expect(maxActive).to.equal(1);
            expect(order).to.deep.equal([
                'start:first.op',
                'end:first.op',
                'start:second.op',
                'end:second.op',
            ]);
        });

        it('wraps queue reset rejections as bridge errors', async function () {
            let releaseFirst;
            const { bridge } = createBridge({
                async call() {
                    await new Promise((resolve) => {
                        releaseFirst = resolve;
                    });
                    return 'late';
                },
            });
            const queue = new ActionQueue();
            const wpp = createWppFacade({
                _wppBridge: bridge,
                _core: { actions: queue },
            });

            const pending = wpp.call('chat.sendTextMessage');
            await Promise.resolve();
            queue.reset();
            const error = await capture(pending);
            expect(error).to.be.instanceOf(WppBridgeError);
            expect(error.code).to.equal('WPP_BRIDGE');
            expect(error.message).to.contain('reset');
            releaseFirst();
        });
    });

    describe('events', function () {
        it('subscribes, deduplicates, catches listener errors and unsubscribes', function () {
            const { bridge, subscriptions, unsubscriptions } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });
            const received = [];
            const handler = (payload) => received.push(payload);

            const chained = wpp.on('chat.new_message', handler);
            expect(chained).to.equal(wpp);
            wpp.on('chat.new_message', handler);
            expect(subscriptions).to.have.length(1);
            const entry = subscriptions[0];
            expect(entry.token).to.be.a('string').and.not.be.empty;
            expect(entry.event).to.equal('chat.new_message');

            entry.handler({ id: 'm1' });
            expect(received).to.deep.equal([{ id: 'm1' }]);

            const throwing = () => {
                throw new Error('listener boom');
            };
            wpp.on('chat.new_message', throwing);
            expect(subscriptions).to.have.length(2);
            expect(() => subscriptions[1].handler('payload')).to.not.throw();

            expect(wpp.off('chat.new_message', handler)).to.equal(wpp);
            expect(unsubscriptions).to.have.length(1);
            expect(unsubscriptions[0].token).to.equal(entry.token);
            expect(unsubscriptions[0].event).to.equal('chat.new_message');
            expect(unsubscriptions[0].handler).to.equal(entry.handler);

            wpp.off('chat.new_message', handler);
            wpp.off('chat.new_message', 'not-a-function');
            expect(unsubscriptions).to.have.length(1);

            entry.handler({ id: 'm2' });
            expect(received).to.deep.equal([{ id: 'm1' }, { id: 'm2' }]);
        });

        it('once unsubscribes before invoking and ignores duplicate dispatch', function () {
            const { bridge, subscriptions, unsubscriptions } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });
            const calls = [];
            const handler = (payload) => calls.push(payload);

            expect(wpp.once('conn.ready', handler)).to.equal(wpp);
            expect(subscriptions).to.have.length(1);
            const entry = subscriptions[0];

            entry.handler('first');
            entry.handler('second');

            expect(calls).to.deep.equal(['first']);
            expect(unsubscriptions).to.have.length(1);
            expect(unsubscriptions[0].handler).to.equal(entry.handler);
            expect(wpp.off('conn.ready', handler)).to.equal(wpp);
            expect(unsubscriptions).to.have.length(1);
        });

        it('rejects invalid event names and handlers, and rolls back failed subscribe', function () {
            const { bridge, subscriptions } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });
            const handler = () => {};

            const badEvent = captureSync(() => wpp.on('bad event!', handler));
            expect(badEvent).to.be.instanceOf(WppBridgeError);
            expect(badEvent.code).to.equal('WPP_INVALID_EVENT');

            const badHandler = captureSync(() => wpp.on('valid.event', 'x'));
            expect(badHandler).to.be.instanceOf(WppBridgeError);
            expect(badHandler.code).to.equal('WPP_INVALID_HANDLER');

            const badOnce = captureSync(() => wpp.once('', handler));
            expect(badOnce).to.be.instanceOf(WppBridgeError);
            expect(badOnce.code).to.equal('WPP_INVALID_EVENT');

            const { bridge: failingBridge, unsubscriptions } = createBridge({
                subscribe() {
                    throw new Error('bridge down');
                },
            });
            const failingWpp = createWppFacade({
                _wppBridge: failingBridge,
            });
            const subscribeError = captureSync(() =>
                failingWpp.on('chat.new_message', handler),
            );
            expect(subscribeError).to.be.instanceOf(WppBridgeError);
            failingWpp.off('chat.new_message', handler);
            expect(unsubscriptions).to.have.length(0);
            expect(subscriptions).to.have.length(0);
        });

        it('waitFor resolves, unsubscribes and rejects unavailable engines', async function () {
            const { bridge, subscriptions, unsubscriptions } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });

            const waiting = wpp.waitFor('chat.new_message', 1000);
            expect(subscriptions).to.have.length(1);
            subscriptions[0].handler({ hello: 'world' });

            expect(await waiting).to.deep.equal({ hello: 'world' });
            expect(unsubscriptions).to.have.length(1);
            expect(unsubscriptions[0].handler).to.equal(
                subscriptions[0].handler,
            );
            subscriptions[0].handler({ second: true });
            expect(unsubscriptions).to.have.length(1);
        });

        it('waitFor times out with WPP_TIMEOUT and removes the subscription', async function () {
            const { bridge, subscriptions, unsubscriptions } = createBridge();
            const wpp = createWppFacade({ _wppBridge: bridge });

            const error = await capture(wpp.waitFor('chat.new_message', 15));

            expect(error).to.be.instanceOf(WppBridgeError);
            expect(error.code).to.equal('WPP_TIMEOUT');
            expect(subscriptions).to.have.length(1);
            expect(unsubscriptions).to.have.length(1);
            expect(unsubscriptions[0].handler).to.equal(
                subscriptions[0].handler,
            );
        });
    });
});
