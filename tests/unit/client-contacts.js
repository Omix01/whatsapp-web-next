const { expect } = require('chai');

const Client = require('../../src/Client');
const { Events } = require('../../src/util/Constants');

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

function evaluateInProcess(fn, ...args) {
    return fn(...args);
}

async function withWindow(windowObject, callback) {
    const hadWindow = Object.prototype.hasOwnProperty.call(global, 'window');
    const previousWindow = global.window;
    global.window = windowObject;
    try {
        return await callback();
    } finally {
        if (hadWindow) global.window = previousWindow;
        else delete global.window;
    }
}

describe('Client contact lookups', function () {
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
        await withWindow(
            {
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
            },
            async () => {
                const client = createClient((fn) => fn());

                const blocked = await client.getBlockedContacts();

                expect(blocked).to.have.length(1);
                expect(blocked[0].id._serialized).to.equal(
                    '5511999999999@c.us',
                );
            },
        );
    });

    describe('getContactLidAndPhone', function () {
        it('maps lid and phone values from serialized ids and raw $1 fields', async function () {
            const seen = [];
            await withWindow(
                {
                    WWebJS: {
                        enforceLidAndPnRetrieval: async (userId) => {
                            seen.push(userId);
                            if (userId === '111@c.us') {
                                return {
                                    lid: { _serialized: '111@lid' },
                                    phone: { _serialized: '111@c.us' },
                                };
                            }
                            return {
                                lid: { $1: '222@lid' },
                                phone: { $1: '222@c.us' },
                            };
                        },
                    },
                },
                async () => {
                    const client = createClient(evaluateInProcess);

                    const result = await client.getContactLidAndPhone([
                        '111@c.us',
                        '222@c.us',
                    ]);

                    expect(seen).to.deep.equal(['111@c.us', '222@c.us']);
                    expect(result).to.deep.equal([
                        { lid: '111@lid', pn: '111@c.us' },
                        { lid: '222@lid', pn: '222@c.us' },
                    ]);
                },
            );
        });

        it('wraps a single id and exposes unresolved fields as undefined', async function () {
            const seen = [];
            await withWindow(
                {
                    WWebJS: {
                        enforceLidAndPnRetrieval: async (userId) => {
                            seen.push(userId);
                            return {};
                        },
                    },
                },
                async () => {
                    const client = createClient(evaluateInProcess);

                    const result =
                        await client.getContactLidAndPhone('111@c.us');

                    expect(seen).to.deep.equal(['111@c.us']);
                    expect(result).to.deep.equal([
                        { lid: undefined, pn: undefined },
                    ]);
                },
            );
        });

        it('propagates lookup failures', async function () {
            await withWindow(
                {
                    WWebJS: {
                        enforceLidAndPnRetrieval: async () => {
                            throw new Error('lookup failed');
                        },
                    },
                },
                async () => {
                    const client = createClient(evaluateInProcess);

                    let error;
                    try {
                        await client.getContactLidAndPhone(['111@c.us']);
                    } catch (err) {
                        error = err;
                    }

                    expect(error).to.be.an('error');
                    expect(error.message).to.equal('lookup failed');
                },
            );
        });
    });

    describe('getContactDeviceCount', function () {
        it('returns the number of devices for a valid result', async function () {
            const created = [];
            const queried = [];
            await withWindow(
                {
                    require: (name) => {
                        if (name === 'WAWebWidFactory') {
                            return {
                                createWid: (userId) => {
                                    created.push(userId);
                                    return { userId };
                                },
                            };
                        }
                        if (name === 'WAWebApiDeviceList') {
                            return {
                                getDeviceIds: async (wids) => {
                                    queried.push(wids);
                                    return [
                                        { devices: ['device-1', 'device-2'] },
                                    ];
                                },
                            };
                        }
                        throw new Error(`unexpected module: ${name}`);
                    },
                },
                async () => {
                    const client = createClient(evaluateInProcess);

                    const count =
                        await client.getContactDeviceCount('111@c.us');

                    expect(count).to.equal(2);
                    expect(created).to.deep.equal(['111@c.us']);
                    expect(queried).to.deep.equal([[{ userId: '111@c.us' }]]);
                },
            );
        });

        it('returns 0 for empty, missing or malformed device entries', async function () {
            const responses = [
                [],
                [null],
                [{ devices: null }],
                [{ devices: 'not-an-array' }],
            ];
            for (const response of responses) {
                await withWindow(
                    {
                        require: (name) => {
                            if (name === 'WAWebWidFactory') {
                                return { createWid: (userId) => userId };
                            }
                            return { getDeviceIds: async () => response };
                        },
                    },
                    async () => {
                        const client = createClient(evaluateInProcess);

                        const count =
                            await client.getContactDeviceCount('111@c.us');

                        expect(count).to.equal(0);
                    },
                );
            }
        });

        it('propagates device lookup failures', async function () {
            await withWindow(
                {
                    require: (name) => {
                        if (name === 'WAWebWidFactory') {
                            return { createWid: (userId) => userId };
                        }
                        return {
                            getDeviceIds: async () => {
                                throw new Error('device lookup failed');
                            },
                        };
                    },
                },
                async () => {
                    const client = createClient(evaluateInProcess);

                    let error;
                    try {
                        await client.getContactDeviceCount('111@c.us');
                    } catch (err) {
                        error = err;
                    }

                    expect(error).to.be.an('error');
                    expect(error.message).to.equal('device lookup failed');
                },
            );
        });
    });

    it('keeps the runtime event catalog free of the removed CALL alias', function () {
        expect(Events.INCOMING_CALL).to.equal('call');
        expect(Events.CALL).to.equal(undefined);
    });
});
