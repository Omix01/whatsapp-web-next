const { createHash } = require('node:crypto');
const { expect } = require('chai');

const { EventBus, dedupeKey } = require('../../src/core/EventBus');
const {
    WppBridgeError,
    redactIdentifiers,
} = require('../../src/core/WppErrors');

function createClient() {
    const events = [];
    return {
        events,
        emit(type, ...args) {
            events.push({ type, args });
            return true;
        },
    };
}

function message(id, extra = {}) {
    return {
        id: { _serialized: id },
        body: 'synthetic body',
        ...extra,
    };
}

describe('core EventBus', function () {
    it('emits once when wwjs and wpp publish the same message id', function () {
        const client = createClient();
        const bus = new EventBus({ client });
        const payload = message('false_000000000000000@c.us_AAA');

        expect(bus.publish('message', payload, { source: 'wwjs' })).to.equal(
            true,
        );
        expect(bus.publish('message', payload, { source: 'wpp' })).to.equal(
            false,
        );
        expect(client.events).to.have.length(1);
        expect(client.events[0].type).to.equal('message');
        expect(client.events[0].args).to.deep.equal([payload]);
    });

    it('keeps message and message_create ledgers separate', function () {
        const client = createClient();
        const bus = new EventBus({ client });
        const payload = message('false_000000000000000@c.us_AAA');

        expect(bus.publish('message', payload)).to.equal(true);
        expect(bus.publish('message_create', payload)).to.equal(true);
        expect(bus.publish('message', payload)).to.equal(false);
        expect(bus.publish('message_create', payload)).to.equal(false);
        expect(client.events.map((entry) => entry.type)).to.deep.equal([
            'message',
            'message_create',
        ]);
    });

    it('emits different message ids separately', function () {
        const client = createClient();
        const bus = new EventBus({ client });

        expect(bus.publish('message', message('id-a'))).to.equal(true);
        expect(bus.publish('message', message('id-b'))).to.equal(true);
        expect(client.events).to.have.length(2);
    });

    it('dedupes acks per ack value', function () {
        const client = createClient();
        const bus = new EventBus({ client });
        const payload = message('id-a');

        expect(
            bus.publishArgs('message_ack', [payload, 1], { source: 'wwjs' }),
        ).to.equal(true);
        expect(bus.publish('message_ack', payload, { ack: 1 })).to.equal(false);
        expect(
            bus.publishArgs('message_ack', [payload, 2], { source: 'wwjs' }),
        ).to.equal(true);
        expect(
            bus.publish('message_ack', payload, {
                ack: 2,
                source: 'wpp',
            }),
        ).to.equal(false);

        expect(client.events).to.have.length(2);
        expect(client.events[0].args).to.deep.equal([payload, 1]);
        expect(client.events[1].args).to.deep.equal([payload, 2]);
    });

    it('hashes edited message bodies into the dedupe key', function () {
        const payload = message('id-a');
        const bodyHash = createHash('sha256')
            .update('new body', 'utf8')
            .digest('hex');
        const key = dedupeKey('message_edit', payload, { newBody: 'new body' });

        expect(key).to.equal(`edit:id-a:${bodyHash}`);
        expect(key).to.not.include('new body');
        expect(
            dedupeKey('message_edit', payload, { newBody: 'other body' }),
        ).to.not.equal(key);

        const client = createClient();
        const bus = new EventBus({ client });
        expect(
            bus.publishArgs('message_edit', [payload, 'new body', 'old body']),
        ).to.equal(true);
        expect(bus.publishArgs('message_edit', [payload, 'new body'])).to.equal(
            false,
        );
        expect(
            bus.publishArgs('message_edit', [payload, 'other body']),
        ).to.equal(true);
        expect(client.events).to.have.length(2);
    });

    it('clears the ledger on generation bump and allows the same event again', function () {
        const client = createClient();
        const bus = new EventBus({ client });
        const payload = message('id-a');

        expect(bus.publish('message', payload)).to.equal(true);
        expect(bus.publish('message', payload)).to.equal(false);

        expect(bus.bumpGeneration()).to.equal(1);
        expect(bus.generation).to.equal(1);
        expect(bus.ledgerSize).to.equal(0);
        expect(bus.publish('message', payload)).to.equal(true);

        expect(bus.setGeneration(1)).to.equal(1);
        expect(bus.publish('message', payload)).to.equal(false);

        expect(bus.setGeneration(2)).to.equal(2);
        expect(bus.publish('message', payload)).to.equal(true);
        expect(client.events).to.have.length(3);
    });

    it('emits authenticated and ready once per generation', function () {
        const client = createClient();
        const bus = new EventBus({ client });

        expect(bus.publish('ready')).to.equal(true);
        expect(bus.publish('ready')).to.equal(false);
        expect(bus.publish('authenticated')).to.equal(true);
        expect(bus.publish('authenticated')).to.equal(false);
        expect(client.events[0].args).to.deep.equal([]);

        bus.bumpGeneration();
        expect(bus.publish('ready')).to.equal(true);
        expect(bus.publish('authenticated')).to.equal(true);
        expect(client.events).to.have.length(4);
    });

    it('redacts synthetic identifiers in error helpers', function () {
        const error = new WppBridgeError(
            'bridge failed for 000000000000000@c.us and 000000000000000@lid',
        );

        expect(error.message).to.equal(
            'bridge failed for [redacted-id] and [redacted-id]',
        );
        expect(redactIdentifiers('failed for 000000000000000@c.us')).to.equal(
            'failed for [redacted-id]',
        );
    });

    it('builds stable keys for reaction, revoke, unread, group and call events', function () {
        const baseKey = dedupeKey('message_revoke_everyone', message('id-a'));
        expect(baseKey).to.equal('revoke:id-a:everyone');
        expect(dedupeKey('message_revoke_me', message('id-a'))).to.equal(
            'revoke:id-a:me',
        );

        expect(
            dedupeKey('message_reaction', {
                id: { _serialized: 'reaction-id' },
                msgId: { _serialized: 'false_000000000000000@c.us_PARENT' },
                senderId: '000000000000000@c.us',
                reaction: 'ok',
                timestamp: 123,
            }),
        ).to.equal(
            'reaction:false_000000000000000@c.us_PARENT:000000000000000@c.us:ok:123',
        );

        expect(
            dedupeKey('unread_count', {
                id: { _serialized: '000000000000000@c.us' },
                unreadCount: 2,
            }),
        ).to.equal('unread:000000000000000@c.us:2');

        expect(
            dedupeKey('group_join', {
                chatId: '000000000000000@g.us',
                type: 'add',
                recipientIds: ['b@c.us', 'a@c.us'],
                timestamp: 12,
            }),
        ).to.equal('group:000000000000000@g.us:add:a@c.us,b@c.us:2');

        expect(dedupeKey('call', { id: 'call-1' })).to.equal(
            'call:call-1:incoming',
        );
        expect(
            dedupeKey('call', { id: 'call-1' }, { state: 'ended' }),
        ).to.equal('call:call-1:ended');
    });

    it('does not dedupe events without a usable key', function () {
        const client = createClient();
        const bus = new EventBus({ client });

        expect(dedupeKey('message', { body: 'no id' })).to.equal(null);
        expect(bus.publish('message', { body: 'no id' })).to.equal(true);
        expect(bus.publish('message', { body: 'no id' })).to.equal(true);
        expect(bus.publish('change_state', 'CONNECTED')).to.equal(true);
        expect(bus.publish('change_state', 'CONNECTED')).to.equal(true);
        expect(client.events).to.have.length(4);
    });

    it('expires ledger entries after the TTL', function () {
        let now = 1000;
        const client = createClient();
        const bus = new EventBus({
            client,
            now: () => now,
            ttlMs: 10,
        });
        const payload = message('id-a');

        expect(bus.publish('message', payload)).to.equal(true);
        expect(bus.publish('message', payload)).to.equal(false);

        now += 11;
        expect(bus.ledgerSize).to.equal(0);
        expect(bus.publish('message', payload)).to.equal(true);
        expect(client.events).to.have.length(2);
    });

    it('evicts the oldest ledger entry when maxEntries is reached', function () {
        const client = createClient();
        const bus = new EventBus({ client, maxEntries: 2 });

        expect(bus.publish('message', message('id-a'))).to.equal(true);
        expect(bus.publish('message', message('id-b'))).to.equal(true);
        expect(bus.publish('message', message('id-c'))).to.equal(true);
        expect(bus.ledgerSize).to.equal(2);

        expect(bus.publish('message', message('id-a'))).to.equal(true);
        expect(bus.publish('message', message('id-b'))).to.equal(true);
        expect(client.events).to.have.length(5);
    });

    it('does not forward meta or extra args to listeners', function () {
        const client = createClient();
        const bus = new EventBus({ client });
        const payload = message('id-a');

        expect(
            bus.publishArgs('message_ack', [payload, 2], {
                source: 'wpp',
                trace: 'internal',
            }),
        ).to.equal(true);
        expect(client.events[0].args).to.deep.equal([payload, 2]);
        expect(client.events[0].args).to.not.include('wpp');
    });

    it('validates arguments and emitter availability', function () {
        const client = createClient();
        const bus = new EventBus({ client });

        expect(() => bus.publish('')).to.throw(TypeError);
        expect(() => bus.publishArgs('message', 'not-an-array')).to.throw(
            TypeError,
        );
        expect(() => bus.setGeneration(-1)).to.throw(TypeError);

        const emitterless = new EventBus({});
        expect(() => emitterless.publish('message', message('id-a'))).to.throw(
            WppBridgeError,
        );
    });
});
