const { expect } = require('chai');
const EventEmitter = require('events');

const Client = require('../../src/Client');
const { Events, WAState } = require('../../src/util/Constants');

class FakePage extends EventEmitter {
    constructor() {
        super();
        this.exposed = {};
        this.evaluated = [];
        this._waitCalls = 0;
    }

    async evaluate(fn, ...args) {
        const source = Function.prototype.toString.call(fn);
        if (source.includes('window[name]')) return false;
        this.evaluated.push({ source, args });
        if (source.includes('Socket.takeover')) {
            throw new Error('page closed');
        }
        return undefined;
    }

    async exposeFunction(name, fn) {
        this.exposed[name] = fn;
    }

    async waitForFunction() {
        this._waitCalls += 1;
        if (this._waitCalls === 1) return undefined;
        return {
            jsonValue: async () => ({ need: true, state: 'UNPAIRED' }),
        };
    }
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Client lifecycle guards', function () {
    it('replaces the QR loading-screen listener on re-inject', async function () {
        const client = new Client();
        const page = new FakePage();
        client.pupPage = page;

        await client.inject();
        await client.inject();

        expect(client.listenerCount(Events.LOADING_SCREEN)).to.equal(1);
        expect(client.listeners(Events.LOADING_SCREEN)).to.include(
            client._qrLoadingListener,
        );
    });

    it('always destroys the auth strategy and clears resources on destroy', async function () {
        let destroyed = 0;
        const client = new Client({
            authStrategy: {
                setup() {},
                async destroy() {
                    destroyed += 1;
                },
            },
        });
        client.pupBrowser = {
            isConnected: () => true,
            close: async () => {
                throw new Error('close failed');
            },
        };
        client._takeoverTimer = setTimeout(() => {}, 60000);
        const listener = () => {};
        client._qrLoadingListener = listener;
        client.on(Events.LOADING_SCREEN, listener);

        let error;
        try {
            await client.destroy();
        } catch (err) {
            error = err;
        }

        expect(error).to.be.an('error');
        expect(error.message).to.equal('close failed');
        expect(destroyed).to.equal(1);
        expect(client._takeoverTimer).to.equal(null);
        expect(client._qrLoadingListener).to.equal(null);
        expect(client.listenerCount(Events.LOADING_SCREEN)).to.equal(0);
    });

    it('still logs out the auth strategy when browser close fails', async function () {
        let loggedOut = 0;
        const client = new Client({
            authStrategy: {
                setup() {},
                async logout() {
                    loggedOut += 1;
                },
            },
        });
        client.pupPage = { evaluate: async () => undefined };
        client.pupBrowser = {
            close: async () => {
                throw new Error('close failed');
            },
        };

        let error;
        try {
            await client.logout();
        } catch (err) {
            error = err;
        }

        expect(error).to.be.an('error');
        expect(loggedOut).to.equal(1);
    });

    it('replaces the pending takeover timer on repeated conflicts', async function () {
        const client = new Client({
            takeoverOnConflict: true,
            takeoverTimeoutMs: 10,
        });
        const page = new FakePage();
        client.pupPage = page;
        await client.attachEventListeners();
        const onState = page.exposed.onAppStateChangedEvent;
        expect(onState).to.be.a('function');

        await onState(WAState.CONFLICT);
        const firstTimer = client._takeoverTimer;
        expect(firstTimer).to.not.equal(null);
        await onState(WAState.CONFLICT);
        expect(client._takeoverTimer).to.not.equal(null);
        expect(client._takeoverTimer).to.not.equal(firstTimer);

        await wait(40);

        expect(client._takeoverTimer).to.equal(null);
        expect(
            page.evaluated.filter((entry) =>
                entry.source.includes('Socket.takeover'),
            ),
        ).to.have.length(1);
    });

    it('clears a pending takeover timer on destroy', async function () {
        const client = new Client({
            takeoverOnConflict: true,
            takeoverTimeoutMs: 60000,
        });
        const page = new FakePage();
        client.pupPage = page;
        await client.attachEventListeners();

        await page.exposed.onAppStateChangedEvent(WAState.CONFLICT);
        expect(client._takeoverTimer).to.not.equal(null);

        await client.destroy();

        expect(client._takeoverTimer).to.equal(null);
    });

    it('rejects concurrent initialize calls without starting a second run', async function () {
        const client = new Client();
        let release;
        let starts = 0;
        client._initialize = () => {
            starts += 1;
            return new Promise((resolve) => {
                release = resolve;
            });
        };

        const first = client.initialize();
        let error;
        try {
            await client.initialize();
        } catch (caught) {
            error = caught;
        }

        expect(error).to.be.an('error');
        expect(error.message).to.equal(
            'Client initialization is already in progress.',
        );
        expect(starts).to.equal(1);
        expect(client._initPromise).to.not.equal(null);

        release();
        await first;
        expect(client._initPromise).to.equal(null);
    });

    it('detaches the framenavigated listener on destroy', async function () {
        const client = new Client();
        const page = new FakePage();
        client.pupPage = page;
        client._registerFramenavigatedHandler();
        expect(page.listenerCount('framenavigated')).to.equal(1);

        await client.destroy();

        expect(page.listenerCount('framenavigated')).to.equal(0);
        expect(client._framenavigatedListener).to.equal(null);
        expect(client._framenavigatedRegistered).to.equal(false);
    });

    it('ignores late navigations when the page cannot remove listeners', async function () {
        const client = new Client();
        let handler;
        const page = {
            on(event, fn) {
                if (event === 'framenavigated') handler = fn;
            },
            evaluate: async () => true,
        };
        let injects = 0;
        client.inject = async () => {
            injects += 1;
        };
        client.pupPage = page;

        client._registerFramenavigatedHandler();
        expect(handler).to.be.a('function');
        await client.destroy();
        expect(client._framenavigatedListener).to.equal(null);

        await handler({
            parentFrame: () => null,
            url: () => 'https://web.whatsapp.com/',
        });
        expect(injects).to.equal(0);
    });
});
