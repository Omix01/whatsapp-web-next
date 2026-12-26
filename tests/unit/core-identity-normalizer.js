const { expect } = require('chai');

const {
    IdentityNormalizer,
    normalizeId,
} = require('../../src/core/IdentityNormalizer');
const {
    WppBridgeError,
    WppSerializationError,
} = require('../../src/core/WppErrors');
const Message = require('../../src/structures/Message');
const Chat = require('../../src/structures/Chat');
const GroupChat = require('../../src/structures/GroupChat');
const Channel = require('../../src/structures/Channel');
const Contact = require('../../src/structures/Contact');
const BusinessContact = require('../../src/structures/BusinessContact');
const GroupNotification = require('../../src/structures/GroupNotification');
const MessageMedia = require('../../src/structures/MessageMedia');

const CHAT_ID = '000000000000000@c.us';
const GROUP_ID = '000000000000000@g.us';
const MESSAGE_SERIALIZED = 'false_000000000000000@c.us_ABC';

function createClient() {
    const calls = [];
    return {
        calls,
        async getMessageById(id) {
            calls.push(id);
            return { sentinel: id };
        },
    };
}

function messageId() {
    return {
        _serialized: MESSAGE_SERIALIZED,
        id: 'ABC',
        remote: CHAT_ID,
        fromMe: false,
    };
}

function createMessage(client) {
    return new Message(client, {
        id: messageId(),
        t: 1,
        type: 'chat',
        body: 'hello',
        ack: 1,
    });
}

function createChat(client) {
    return new Chat(client, {
        id: { _serialized: CHAT_ID },
        formattedTitle: 'Saved chat',
        isGroup: false,
    });
}

function createContact(client) {
    return new Contact(client, {
        id: { _serialized: CHAT_ID },
        userid: '000000000000000',
        name: 'Saved contact',
        pushname: 'Push',
        isBusiness: false,
    });
}

function createGroupNotification(client) {
    return new GroupNotification(client, {
        id: {
            _serialized: `false_${GROUP_ID}_N1`,
            remote: GROUP_ID,
            id: 'N1',
            fromMe: false,
        },
        subtype: 'add',
        t: 10,
        recipients: [],
    });
}

describe('core IdentityNormalizer', function () {
    describe('normalizeId', function () {
        it('accepts serialized, $1, user/server, MsgKey and plain values', function () {
            expect(normalizeId({ _serialized: CHAT_ID })).to.equal(CHAT_ID);
            expect(normalizeId({ $1: '000000000000000@lid' })).to.equal(
                '000000000000000@lid',
            );
            expect(
                normalizeId({ user: '000000000000000', server: 'c.us' }),
            ).to.equal(CHAT_ID);
            expect(
                normalizeId({
                    remote: { _serialized: CHAT_ID },
                    id: 'ABC',
                    fromMe: true,
                }),
            ).to.equal(`true_${CHAT_ID}_ABC`);
            expect(normalizeId('  status@broadcast  ')).to.equal(
                'status@broadcast',
            );
            expect(normalizeId(12345)).to.equal('12345');
            expect(normalizeId(null)).to.equal(null);
            expect(normalizeId({})).to.equal(null);
            expect(normalizeId({ user: '', server: 'c.us' })).to.equal(null);
        });

        it('preserves every supported identifier domain', function () {
            const ids = [
                CHAT_ID,
                '000000000000000@s.whatsapp.net',
                '000000000000000@lid',
                GROUP_ID,
                'status@broadcast',
                '000000000000000@newsletter',
            ];

            for (const id of ids) {
                expect(normalizeId(id)).to.equal(id);
            }
        });
    });

    describe('toWppArg', function () {
        it('converts public structures and MessageMedia to bridge arguments', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const message = createMessage(client);
            const chat = createChat(client);
            const contact = createContact(client);
            const notification = createGroupNotification(client);
            const media = new MessageMedia('image/png', 'ZGF0YQ==', 'a.png', 4);

            expect(normalizer.toWppArg(message)).to.equal(MESSAGE_SERIALIZED);
            expect(normalizer.toWppArg(chat)).to.equal(CHAT_ID);
            expect(normalizer.toWppArg(contact)).to.equal(CHAT_ID);
            expect(normalizer.toWppArg(notification)).to.equal(
                `false_${GROUP_ID}_N1`,
            );

            const mediaArg = normalizer.toWppArg(media);
            expect(mediaArg).to.deep.equal({
                mimetype: 'image/png',
                filename: 'a.png',
                data: 'ZGF0YQ==',
            });
            expect(mediaArg).to.not.have.property('filesize');
        });

        it('maps arrays, plain objects, Map, Set and Date values', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const message = createMessage(client);
            const contact = createContact(client);

            expect(
                normalizer.toWppArg({
                    list: [message, contact],
                    nested: { flag: true },
                    map: new Map([['key', message]]),
                    set: new Set([contact]),
                    when: new Date('2026-01-02T03:04:05.000Z'),
                    empty: null,
                }),
            ).to.deep.equal({
                list: [MESSAGE_SERIALIZED, CHAT_ID],
                nested: { flag: true },
                map: { key: MESSAGE_SERIALIZED },
                set: [CHAT_ID],
                when: '2026-01-02T03:04:05.000Z',
                empty: null,
            });
        });

        it('rejects functions, symbols, bigints, cycles and id-less structures', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const cyclic = {};
            cyclic.self = cyclic;

            expect(() => normalizer.toWppArg(() => {})).to.throw(
                WppSerializationError,
            );
            expect(() => normalizer.toWppArg(Symbol('x'))).to.throw(
                WppSerializationError,
            );
            expect(() => normalizer.toWppArg(1n)).to.throw(
                WppSerializationError,
            );
            expect(() => normalizer.toWppArg(cyclic)).to.throw(
                WppSerializationError,
            );
            expect(() => normalizer.toWppArg(new Chat(client, {}))).to.throw(
                WppSerializationError,
            );
        });
    });

    describe('fromWppResult', function () {
        it('rebuilds Message, Chat, GroupChat and Channel from snapshots', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            const message = normalizer.fromWppResult({
                id: messageId(),
                t: 1,
                type: 'chat',
                body: 'hello',
            });
            expect(message).to.be.instanceOf(Message);
            expect(message.client).to.equal(client);
            expect(message.id._serialized).to.equal(MESSAGE_SERIALIZED);
            expect(message.body).to.equal('hello');

            const privateChat = normalizer.fromWppResult({
                id: CHAT_ID,
                formattedTitle: 'Saved chat',
                isGroup: false,
                unreadCount: 1,
            });
            expect(privateChat).to.be.instanceOf(Chat);
            expect(privateChat.name).to.equal('Saved chat');
            expect(privateChat.id._serialized).to.equal(CHAT_ID);

            const groupChat = normalizer.fromWppResult({
                id: GROUP_ID,
                formattedTitle: 'Group chat',
                isGroup: true,
                unreadCount: 0,
                groupMetadata: {},
            });
            expect(groupChat).to.be.instanceOf(GroupChat);
            expect(groupChat.isGroup).to.equal(true);

            const channel = normalizer.fromWppResult({
                id: '000000000000000@newsletter',
                name: 'Channel',
                isChannel: true,
                formattedTitle: 'Channel',
            });
            expect(channel).to.be.instanceOf(Channel);
        });

        it('parses a serialized message id string into a MsgKey object', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            const message = normalizer.fromWppResult({
                id: MESSAGE_SERIALIZED,
                t: 1,
                type: 'chat',
                body: 'hello',
            });

            expect(message).to.be.instanceOf(Message);
            expect(message.id._serialized).to.equal(MESSAGE_SERIALIZED);
            expect(message.id.fromMe).to.equal(false);
            expect(message.id.remote).to.equal(CHAT_ID);
            expect(message.id.id).to.equal('ABC');
        });

        it('rebuilds business and private contacts from snapshots', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            const privateContact = normalizer.fromWppResult({
                id: { _serialized: CHAT_ID },
                userid: '000000000000000',
                pushname: 'Push',
                isBusiness: false,
            });
            expect(privateContact).to.be.instanceOf(Contact);
            expect(privateContact.number).to.equal('000000000000000');
            expect(privateContact.pushname).to.equal('Push');

            const businessContact = normalizer.fromWppResult({
                id: { _serialized: CHAT_ID },
                userid: '000000000000000',
                pushname: 'Biz',
                isBusiness: true,
                businessProfile: { description: 'Shop' },
            });
            expect(businessContact).to.be.instanceOf(BusinessContact);
            expect(businessContact.isBusiness).to.equal(true);
        });

        it('returns raw snapshots when requested', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const snapshot = {
                id: { _serialized: 'id-send' },
                ack: 2,
            };

            expect(normalizer.fromWppResult(snapshot, { raw: true })).to.equal(
                snapshot,
            );
            expect(client.calls).to.have.length(0);
        });

        it('resolves send results through getMessageById', async function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            const result = await normalizer.fromWppResult({
                id: { _serialized: 'false_000000000000000@c.us_SENT' },
                ack: 2,
            });

            expect(result).to.deep.equal({
                sentinel: 'false_000000000000000@c.us_SENT',
            });
            expect(client.calls).to.deep.equal([
                'false_000000000000000@c.us_SENT',
            ]);
        });

        it('supports serialize()/toJSON() models and explicit kinds', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            const serialized = normalizer.fromWppResult({
                serialize() {
                    return {
                        id: { _serialized: CHAT_ID },
                        formattedTitle: 'Serialized chat',
                        isGroup: false,
                    };
                },
            });
            expect(serialized).to.be.instanceOf(Chat);
            expect(serialized.name).to.equal('Serialized chat');

            const toJson = normalizer.fromWppResult({
                toJSON() {
                    return {
                        id: { _serialized: CHAT_ID },
                        userid: '000000000000000',
                        pushname: 'To JSON',
                    };
                },
            });
            expect(toJson).to.be.instanceOf(Contact);
            expect(toJson.pushname).to.equal('To JSON');

            const forcedContact = normalizer.fromWppResult(
                { id: { _serialized: CHAT_ID }, name: 'Minimal' },
                { kind: 'contact' },
            );
            expect(forcedContact).to.be.instanceOf(Contact);

            const forcedChat = normalizer.fromWppResult(
                { id: CHAT_ID, name: 'Minimal' },
                { kind: 'chat' },
            );
            expect(forcedChat).to.be.instanceOf(Chat);
        });

        it('returns public structures unchanged and arrays mapped', async function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const message = createMessage(client);

            expect(normalizer.fromWppResult(message)).to.equal(message);

            const results = await Promise.all(
                normalizer.fromWppResult([
                    { id: { _serialized: 'id-send' }, ack: 1 },
                    {
                        id: { _serialized: CHAT_ID },
                        formattedTitle: 'Array chat',
                        isGroup: false,
                    },
                    'scalar',
                ]),
            );
            expect(results[0]).to.deep.equal({ sentinel: 'id-send' });
            expect(results[1]).to.be.instanceOf(Chat);
            expect(results[2]).to.equal('scalar');
        });

        it('returns unclassified snapshots unchanged', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });
            const snapshot = { id: { _serialized: CHAT_ID } };

            expect(normalizer.fromWppResult(snapshot)).to.equal(snapshot);
            expect(normalizer.fromWppResult(42)).to.equal(42);
            expect(normalizer.fromWppResult(null)).to.equal(null);
        });

        it('throws typed errors for bad send results and serialization failures', function () {
            const client = createClient();
            const normalizer = new IdentityNormalizer({ client });

            expect(() =>
                normalizer.fromWppResult(
                    { id: null, ack: 1 },
                    { kind: 'send' },
                ),
            ).to.throw(WppSerializationError);

            const noLookup = new IdentityNormalizer({ client: {} });
            expect(() =>
                noLookup.fromWppResult({
                    id: { _serialized: 'id-send' },
                    ack: 1,
                }),
            ).to.throw(WppBridgeError);

            expect(() =>
                normalizer.fromWppResult({
                    serialize() {
                        throw new Error('boom');
                    },
                }),
            ).to.throw(WppSerializationError);
        });
    });

    describe('LID/PN cache', function () {
        it('stores both lookup directions and expires entries', function () {
            let now = 1000;
            const normalizer = new IdentityNormalizer({
                now: () => now,
                lidPnTtlMs: 100,
                lidPnMaxEntries: 4,
            });
            const lid = '000000000000000@lid';
            const pn = CHAT_ID;

            expect(normalizer.rememberLidPn({ lid, pn })).to.equal(true);
            expect(normalizer.lookupLidPn(lid)).to.equal(pn);
            expect(normalizer.lookupLidPn({ $1: pn })).to.equal(lid);
            expect(normalizer.lidPnCacheSize).to.equal(2);

            now += 101;
            expect(normalizer.lookupLidPn(lid)).to.equal(null);
            expect(normalizer.lookupLidPn(pn)).to.equal(null);
        });

        it('evicts oldest entries and ignores invalid mappings', function () {
            const normalizer = new IdentityNormalizer({
                lidPnMaxEntries: 2,
            });

            expect(
                normalizer.rememberLidPn({ lid: 'a@lid', pn: 'a@c.us' }),
            ).to.equal(true);
            expect(
                normalizer.rememberLidPn({ lid: 'b@lid', pn: 'b@c.us' }),
            ).to.equal(true);
            expect(normalizer.lidPnCacheSize).to.equal(2);
            expect(normalizer.lookupLidPn('a@lid')).to.equal(null);
            expect(normalizer.lookupLidPn('b@lid')).to.equal('b@c.us');

            expect(normalizer.rememberLidPn({ lid: 'c@lid' })).to.equal(false);
            expect(normalizer.rememberLidPn(null)).to.equal(false);

            normalizer.clearLidPnCache();
            expect(normalizer.lidPnCacheSize).to.equal(0);
        });
    });
});
