const { expect } = require('chai');

const Client = require('../../src/Client');

/**
 * Builds a Client without connecting to WhatsApp. `evaluate` runs the page
 * function in this process, which lets the tests provide their own
 * `window.require` and `window.WWebJS` stubs.
 *
 * @param {Function} evaluate - fake page evaluate implementation
 * @returns {Client} client stub
 */
function createClient(evaluate) {
    const client = Object.create(Client.prototype);
    client.client = client;
    client.pupPage = { evaluate };
    return client;
}

describe('Client contact lookups', function () {
    afterEach(function () {
        delete global.window;
    });

    it('rejects with a clear error when the contact does not exist', async function () {
        const client = createClient(async () => null);

        let error;
        try {
            await client.getContactById('5511999999999@c.us');
        } catch (err) {
            error = err;
        }

        expect(error).to.be.an('error');
        expect(error.message).to.contain('not found');
    });

    it('skips blocked ids that no longer resolve to a contact', async function () {
        global.window = {
            require: () => ({
                Blocklist: {
                    getModelsArray: () => [
                        { id: { _serialized: '5511999999999@c.us' } },
                        { id: { $1: '1234@lid' } },
                    ],
                },
            }),
            WWebJS: {
                getContact: async (id) =>
                    id === '5511999999999@c.us'
                        ? { id: { _serialized: id }, isBusiness: false }
                        : null,
            },
        };
        const client = createClient((fn) => fn());

        const blocked = await client.getBlockedContacts();

        expect(blocked).to.have.length(1);
        expect(blocked[0].id._serialized).to.equal('5511999999999@c.us');
    });
});
