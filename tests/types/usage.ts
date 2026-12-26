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

    // @ts-expect-error client.wpp is not exposed until the wa-js facade is wired
    const facade = client.wpp;
    void facade;
}

void typeCheck;
