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
});
