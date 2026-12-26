const { expect } = require('chai');

const Client = require('../../src/Client');
const { CoreEngine } = require('../../src/core/CoreEngine');
const { EventBus } = require('../../src/core/EventBus');
const { Events } = require('../../src/util/Constants');

function message(id) {
    return { id: { _serialized: id } };
}

describe('Client core wiring', function () {
    it('creates a CoreEngine bound to the client in the constructor', function () {
        const client = new Client();

        expect(client._core).to.be.instanceOf(CoreEngine);
        expect(client._core.client).to.equal(client);
        expect(client._core.events).to.be.instanceOf(EventBus);
        expect(client._core.status).to.equal('initializing');
        expect(client._core.generation).to.equal(0);
    });

    it('routes canonical events through EventBus and preserves arguments', function () {
        const client = new Client();
        const received = [];
        client.on(Events.MESSAGE_RECEIVED, (msg) => {
            received.push(['message', msg]);
        });
        client.on(Events.MESSAGE_ACK, (msg, ack) => {
            received.push(['ack', msg, ack]);
        });
        const payload = message('false_000000000000000@c.us_AAA');

        expect(client._emitEvent(Events.MESSAGE_RECEIVED, payload)).to.equal(
            true,
        );
        expect(client._emitEvent(Events.MESSAGE_RECEIVED, payload)).to.equal(
            false,
        );
        expect(received).to.have.length(1);
        expect(received[0]).to.deep.equal(['message', payload]);

        expect(client._emitEvent(Events.MESSAGE_ACK, payload, 1)).to.equal(
            true,
        );
        expect(client._emitEvent(Events.MESSAGE_ACK, payload, 1)).to.equal(
            false,
        );
        expect(client._emitEvent(Events.MESSAGE_ACK, payload, 2)).to.equal(
            true,
        );
        expect(received.slice(1)).to.deep.equal([
            ['ack', payload, 1],
            ['ack', payload, 2],
        ]);
    });

    it('emits authenticated and ready once per generation', function () {
        const client = new Client();
        let ready = 0;
        let authenticated = 0;
        client.on(Events.READY, () => {
            ready++;
        });
        client.on(Events.AUTHENTICATED, () => {
            authenticated++;
        });

        expect(client._emitEvent(Events.READY)).to.equal(true);
        expect(client._emitEvent(Events.READY)).to.equal(false);
        expect(client._emitEvent(Events.AUTHENTICATED, {})).to.equal(true);
        expect(client._emitEvent(Events.AUTHENTICATED, {})).to.equal(false);
        expect(ready).to.equal(1);
        expect(authenticated).to.equal(1);

        client._core.bumpGeneration();

        expect(client._emitEvent(Events.READY)).to.equal(true);
        expect(client._emitEvent(Events.AUTHENTICATED, {})).to.equal(true);
        expect(ready).to.equal(2);
        expect(authenticated).to.equal(2);
    });

    it('keeps non-deduped events and multi-argument payloads intact', function () {
        const client = new Client();
        const progress = [];
        const qr = [];
        client.on(Events.LOADING_SCREEN, (percent, label) => {
            progress.push([percent, label]);
        });
        client.on(Events.QR_RECEIVED, (code) => {
            qr.push(code);
        });

        client._emitEvent(Events.LOADING_SCREEN, 10, 'WhatsApp');
        client._emitEvent(Events.LOADING_SCREEN, 10, 'WhatsApp');
        client._emitEvent(Events.QR_RECEIVED, 'synthetic-qr');
        client._emitEvent(Events.QR_RECEIVED, 'synthetic-qr');

        expect(progress).to.deep.equal([
            [10, 'WhatsApp'],
            [10, 'WhatsApp'],
        ]);
        expect(qr).to.deep.equal(['synthetic-qr', 'synthetic-qr']);
    });

    it('falls back to EventEmitter.emit when no core is attached', function () {
        const stub = Object.create(Client.prototype);
        const seen = [];
        stub.on('custom_event', (value) => {
            seen.push(value);
        });

        expect(stub._emitEvent('custom_event', 1)).to.equal(true);
        expect(seen).to.deep.equal([1]);
    });

    it('bumps generation and resets status at initialize start', async function () {
        const client = new Client();
        client._core.bumpGeneration();
        client._core.setStatus('destroyed');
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
        expect(error.message).to.equal('stop before browser');
        expect(client._core.generation).to.equal(2);
        expect(client._core.events.generation).to.equal(2);
        expect(client._core.status).to.equal('initializing');
    });

    it('bumps generation before reinjecting after top-level navigation', async function () {
        const client = new Client();
        let handler;
        let storeAvailable = true;
        let injectCalls = 0;
        let generationAtInject = null;
        client.pupPage = {
            on(event, fn) {
                if (event === 'framenavigated') handler = fn;
            },
            evaluate: async () => storeAvailable,
        };
        client.inject = async () => {
            injectCalls++;
            generationAtInject = client._core.generation;
        };

        client._registerFramenavigatedHandler();
        expect(handler).to.be.a('function');

        await handler({
            parentFrame: () => ({}),
            url: () => 'https://web.whatsapp.com/',
        });
        await handler({
            parentFrame: () => null,
            url: () => 'https://web.whatsapp.com/',
        });
        expect(injectCalls).to.equal(0);
        expect(client._core.generation).to.equal(0);

        storeAvailable = false;
        await handler({
            parentFrame: () => null,
            url: () => 'https://web.whatsapp.com/',
        });
        expect(injectCalls).to.equal(1);
        expect(generationAtInject).to.equal(1);
        expect(client._core.generation).to.equal(1);
    });

    it('routes real onAddMessageEvent callbacks through the dedupe bus', async function () {
        const client = new Client();
        const exposed = {};
        client.pupPage = {
            evaluate: async () => false,
            exposeFunction: async (name, fn) => {
                exposed[name] = fn;
            },
        };
        await client.attachEventListeners();
        expect(exposed.onAddMessageEvent).to.be.a('function');

        const received = [];
        client.on(Events.MESSAGE_RECEIVED, (msg) => {
            received.push(msg);
        });
        const msg = {
            id: {
                _serialized: 'false_000000000000000@c.us_AAA',
                id: 'AAA',
                remote: '000000000000000@c.us',
                fromMe: false,
            },
            t: 1,
            type: 'chat',
            body: 'hello',
            ack: 1,
        };

        exposed.onAddMessageEvent(msg);
        exposed.onAddMessageEvent(msg);

        expect(received).to.have.length(1);
        expect(received[0].body).to.equal('hello');
        expect(received[0].id._serialized).to.equal(
            'false_000000000000000@c.us_AAA',
        );
    });

    it('marks the core destroyed and clears the ledger on destroy', async function () {
        const client = new Client();
        const payload = message('id-destroy');
        expect(client._emitEvent(Events.MESSAGE_RECEIVED, payload)).to.equal(
            true,
        );
        expect(client._core.events.ledgerSize).to.equal(1);

        await client.destroy();

        expect(client._core.status).to.equal('destroyed');
        expect(client._core.generation).to.equal(1);
        expect(client._core.events.generation).to.equal(1);
        expect(client._core.events.ledgerSize).to.equal(0);
    });
});
