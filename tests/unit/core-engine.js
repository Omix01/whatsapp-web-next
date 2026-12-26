const { expect } = require('chai');

const { CoreEngine, INITIAL_STATUS } = require('../../src/core/CoreEngine');
const {
    ActionQueue,
    ActionQueueResetError,
} = require('../../src/core/ActionQueue');
const { EventBus } = require('../../src/core/EventBus');
const { IdentityNormalizer } = require('../../src/core/IdentityNormalizer');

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

describe('core CoreEngine', function () {
    it('creates the engine services and starts from a clean snapshot', function () {
        const client = createClient();
        const engine = new CoreEngine(client, { now: () => 123 });

        expect(engine.client).to.equal(client);
        expect(engine.events).to.be.instanceOf(EventBus);
        expect(engine.actions).to.be.instanceOf(ActionQueue);
        expect(engine.identity).to.be.instanceOf(IdentityNormalizer);
        expect(engine.identity.client).to.equal(client);
        expect(engine.generation).to.equal(0);
        expect(engine.status).to.equal(INITIAL_STATUS);
        expect(engine.lastActivity).to.equal(null);
        expect(engine.snapshot()).to.deep.equal({
            status: 'initializing',
            generation: 0,
            injected: false,
            wppVersion: null,
            waVersion: null,
            lastActivity: null,
        });
    });

    it('tracks status, injection, versions and activity', function () {
        let now = 100;
        const engine = new CoreEngine(createClient(), { now: () => now });

        expect(engine.setStatus('ready').status).to.equal('ready');
        expect(engine.lastActivity).to.equal(100);

        now = 200;
        expect(engine.setInjected(true).injected).to.equal(true);
        expect(engine.lastActivity).to.equal(200);

        now = 300;
        let snapshot = engine.setVersions({ wppVersion: '4.4.3' });
        expect(snapshot.wppVersion).to.equal('4.4.3');
        expect(snapshot.waVersion).to.equal(null);

        now = 400;
        snapshot = engine.setVersions({ waVersion: '2.3000.1017054665' });
        expect(snapshot.wppVersion).to.equal('4.4.3');
        expect(snapshot.waVersion).to.equal('2.3000.1017054665');
        expect(engine.lastActivity).to.equal(400);

        expect(() => engine.setStatus('')).to.throw(TypeError);
    });

    it('returns snapshots that cannot mutate engine state', function () {
        const engine = new CoreEngine(createClient());
        const snapshot = engine.snapshot();
        snapshot.status = 'changed';
        snapshot.generation = 99;

        expect(engine.status).to.equal('initializing');
        expect(engine.generation).to.equal(0);
    });

    it('bumps generation and clears the event dedupe ledger', function () {
        const client = createClient();
        const engine = new CoreEngine(client);
        const payload = { id: { _serialized: 'id-a' } };

        expect(engine.events.publish('message', payload)).to.equal(true);
        expect(engine.events.publish('message', payload)).to.equal(false);

        expect(engine.bumpGeneration()).to.equal(1);
        expect(engine.generation).to.equal(1);
        expect(engine.events.generation).to.equal(1);
        expect(engine.events.ledgerSize).to.equal(0);

        expect(engine.events.publish('message', payload)).to.equal(true);
        expect(client.events).to.have.length(2);
    });

    it('destroy marks state, resets queued work and bumps generation', async function () {
        const client = createClient();
        const engine = new CoreEngine(client);
        const payload = { id: { _serialized: 'id-a' } };

        expect(engine.events.publish('message', payload)).to.equal(true);
        expect(engine.events.publish('message', payload)).to.equal(false);

        const pending = engine.actions.run(() => new Promise(() => {}), {
            timeoutMs: 0,
        });
        const captured = pending.catch((error) => error);
        const queued = engine.actions.run(() => 'never', { timeoutMs: 0 });
        const queuedCaptured = queued.catch((error) => error);

        const snapshot = engine.destroy();

        expect(snapshot.status).to.equal('destroyed');
        expect(engine.generation).to.equal(1);
        expect(engine.events.generation).to.equal(1);
        expect(engine.actions.activeCount).to.equal(0);
        expect(await captured).to.be.instanceOf(ActionQueueResetError);
        expect(await queuedCaptured).to.be.instanceOf(ActionQueueResetError);
        expect(engine.events.publish('message', payload)).to.equal(true);
    });
});
