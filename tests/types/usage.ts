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
    const authStrategy: WAWebJS.AuthStrategy = client.authStrategy;

    const list = new WAWebJS.List('Choose an option', 'Open', [
        { title: 'Section', rows: [{ id: 'row', title: 'Row' }] },
    ]);
    const listDescription: string = list.description;
    // @ts-expect-error List exposes description, not body, at runtime
    const listBody = list.body;

    const selectedOption: WAWebJS.SelectedPollOption = {
        localId: 1,
        name: 'Option A',
    };
    const selectedOptionId: number = selectedOption.localId;
    void authStrategy;
    void list;
    void listDescription;
    void listBody;
    void selectedOption;
    void selectedOptionId;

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

const profiles = new WAWebJS.ProfileManager({
    root: './.wwebjs_auth',
    rmMaxRetries: 4,
});
const profileDir: string = profiles.dirFor('support');
const profileExists: boolean = profiles.exists('support');
const profileInfo: WAWebJS.ProfileInfo | null = profiles.get('support');
const profileList: WAWebJS.ProfileInfo[] = profiles.list();
const createdProfile: WAWebJS.ProfileInfo = profiles.create('support');
const profileAuth: WAWebJS.LocalAuth = profiles.auth('support', {
    rmMaxRetries: 2,
});
const profileClient: WAWebJS.Client = profiles.client('support', {
    puppeteer: { headless: true },
});
const profileError = new WAWebJS.ProfileError('Profile is locked', {
    code: 'PROFILE_LOCKED',
    dir: profileDir,
});
const profileErrorCode: string = profileError.code;

async function profileChecks(): Promise<void> {
    const removed: boolean = await profiles.remove('support');
    const cleaned: string[] = await profiles.cleanupLocks('support');
    void removed;
    void cleaned;
}

void profileExists;
void profileInfo;
void profileList;
void createdProfile;
void profileAuth;
void profileClient;
void profileErrorCode;
void profileChecks;
void typeCheck;
