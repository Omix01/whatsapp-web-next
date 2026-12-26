import WAWebJS = require('../..');

const options: WAWebJS.ClientOptions = {
    puppeteer: {
        headless: true,
        repairMissingBrowser: false,
    },
    webVersion: '2.3000.1017054665',
    authStrategy: new WAWebJS.NoAuth(),
};

const client = new WAWebJS.Client(options);

async function typeCheck(): Promise<void> {
    await client.initialize();

    client.on('ready', () => {});
    client.on('call', (call) => {
        const id: string = call.id;
        void id;
        return call.reject();
    });

    const callEvent: WAWebJS.Events = WAWebJS.Events.INCOMING_CALL;
    const callValue: string = callEvent;
    void callValue;

    // @ts-expect-error runtime Events has no CALL alias; INCOMING_CALL is canonical
    const removedAlias = WAWebJS.Events.CALL;
    void removedAlias;

    const contact: WAWebJS.Contact = await client.getContactById(
        '000000000000000@c.us',
    );
    const blocked: WAWebJS.Contact[] = await client.getBlockedContacts();
    const mapped: { lid: string; pn: string }[] =
        await client.getContactLidAndPhone(['000000000000000@c.us']);
    const devices: number = await client.getContactDeviceCount(
        '000000000000000@c.us',
    );
    void contact;
    void blocked;
    void mapped;
    void devices;

    const wppOptions: WAWebJS.WppOptions = { enabled: false };
    const withWpp = new WAWebJS.Client({ ...options, wpp: wppOptions });
    const facade: WAWebJS.WppFacade = client.wpp;
    const alias: WAWebJS.WppFacade = client.wppConnect;
    const available: boolean = facade.isAvailable;
    const version: string | null = facade.version;
    const namespaced: Promise<unknown> = facade.chat.sendTextMessage(
        '000000000000000@c.us',
        'hello',
    );
    const explicit: Promise<unknown> = facade.call('chat.sendTextMessage');
    const unsubscribe: WAWebJS.WppFacade = facade.off(
        'chat.new_message',
        () => {},
    );
    const unavailableError: WAWebJS.WppUnavailableError =
        new WAWebJS.WppUnavailableError();
    const errorCode: string = unavailableError.code;
    void withWpp;
    void alias;
    void available;
    void version;
    void namespaced;
    void explicit;
    void unsubscribe;
    void errorCode;
}

void typeCheck;
