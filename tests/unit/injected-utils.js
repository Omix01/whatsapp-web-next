const { expect } = require('chai');

const { LoadUtils } = require('../../src/util/Injected/Utils');

describe('injected Utils', function () {
    let injected;

    beforeEach(function () {
        global.window = { WWebJS: {} };
        LoadUtils();
        injected = global.window.WWebJS;
    });

    afterEach(function () {
        delete global.window;
    });

    describe('getChats', function () {
        it('keeps the chats that serialize and skips the ones that throw', async function () {
            const chats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
            global.window.require = (moduleName) =>
                moduleName === 'WAWebCollections'
                    ? { Chat: { getModelsArray: () => chats } }
                    : {};

            const warnings = [];
            const warn = console.warn;
            console.warn = (message) => warnings.push(message);
            injected.getChatModel = async (chat) => {
                if (chat.id === 'b') throw new Error('No LID for user');
                return { id: chat.id };
            };

            try {
                const models = await injected.getChats();

                expect(models.map((model) => model.id)).to.deep.equal([
                    'a',
                    'c',
                ]);
                expect(warnings).to.have.length(1);
                expect(warnings[0]).to.contain('skipped 1 chat');
            } finally {
                console.warn = warn;
            }
        });

        it('still rejects when every chat fails', async function () {
            global.window.require = () => ({
                Chat: { getModelsArray: () => [{ id: 'a' }] },
            });
            injected.getChatModel = async () => null;

            const warn = console.warn;
            console.warn = () => {};
            try {
                const models = await injected.getChats();
                expect(models).to.deep.equal([]);
            } finally {
                console.warn = warn;
            }
        });
    });

    describe('getChannels', function () {
        it('serializes channels with the channel flag', async function () {
            global.window.require = (moduleName) =>
                moduleName === 'WAWebCollections'
                    ? {
                          WAWebNewsletterCollection: {
                              getModelsArray: () => [{ id: 'newsletter' }],
                          },
                      }
                    : {};

            const seen = [];
            injected.getChatModel = async (channel, options) => {
                seen.push(options);
                return { id: channel.id };
            };

            const models = await injected.getChannels();

            expect(seen).to.deep.equal([{ isChannel: true }]);
            expect(models).to.deep.equal([{ id: 'newsletter' }]);
        });
    });

    describe('contacts', function () {
        const createWid = (user, server = 'c.us') => ({
            user,
            server,
            _serialized: `${user}@${server}`,
            isLid: () => server === 'lid',
        });

        const model = (wid, extra = {}) => ({
            id: wid,
            phoneNumber: null,
            isBusiness: false,
            isEnterprise: false,
            serialize() {
                return { id: wid._serialized, name: `name-${wid.user}` };
            },
            ...extra,
        });

        const stubRequire = (modules) => (moduleName) => {
            if (!(moduleName in modules)) {
                throw new Error(`Cannot find module '${moduleName}'`);
            }
            return modules[moduleName];
        };

        it('returns null for a missing contact model', function () {
            expect(injected.getContactModel(null)).to.equal(null);
        });

        it('keeps the serialized fields when the helper modules are gone', function () {
            global.window.require = stubRequire({});
            const wid = createWid('self');

            const result = injected.getContactModel(model(wid));

            expect(result.id).to.equal('self@c.us');
            expect(result.name).to.equal('name-self');
            expect(result.isBusiness).to.equal(false);
            expect(result.isMyContact).to.equal(false);
            expect(result.isEnterprise).to.equal(false);
        });

        it('exposes a phone number instead of a LID address', function () {
            global.window.require = stubRequire({
                WAWebWidFactory: { createWidFromWidLike: (wid) => wid },
            });
            const wid = createWid('1234', 'lid');

            const result = injected.getContactModel(
                model(wid, { phoneNumber: createWid('5511999999999') }),
            );

            expect(result.id._serialized).to.equal('5511999999999@c.us');
        });

        it('returns null for an id the wid factory cannot parse', async function () {
            global.window.require = stubRequire({
                WAWebWidFactory: {
                    createWid: () => {
                        throw new Error('invalid wid');
                    },
                },
            });

            expect(await injected.getContact('bad')).to.equal(null);
        });

        it('returns null when the contact is not in the store', async function () {
            const wid = createWid('5511999999999');
            global.window.require = stubRequire({
                WAWebWidFactory: { createWid: () => wid },
                WAWebCollections: {
                    Contact: { find: async () => undefined },
                },
            });

            expect(await injected.getContact(wid._serialized)).to.equal(null);
        });

        it('retries a LID address through its phone number', async function () {
            const lid = createWid('1234', 'lid');
            const phone = createWid('5511999999999');
            const contact = model(phone);
            const lookups = [];

            global.window.require = stubRequire({
                WAWebWidFactory: { createWid: () => lid },
                WAWebApiContact: { getPhoneNumber: () => phone },
                WAWebCollections: {
                    Contact: {
                        find: async (wid) => {
                            lookups.push(wid._serialized);
                            return wid._serialized === phone._serialized
                                ? contact
                                : undefined;
                        },
                    },
                },
            });

            const result = await injected.getContact(lid._serialized);

            expect(lookups).to.deep.equal([lid._serialized, phone._serialized]);
            expect(result.id).to.equal(phone._serialized);
        });

        it('still returns a contact when the business profile lookup fails', async function () {
            const wid = createWid('5511999999999');
            const contact = model(wid, { isBusiness: true });

            global.window.require = stubRequire({
                WAWebWidFactory: { createWid: () => wid },
                WAWebCollections: {
                    Contact: { find: async () => contact },
                    BusinessProfile: {
                        find: async () => {
                            throw new Error('profile unavailable');
                        },
                    },
                },
            });

            const result = await injected.getContact(wid._serialized);

            expect(result.id).to.equal(wid._serialized);
        });
    });
});
