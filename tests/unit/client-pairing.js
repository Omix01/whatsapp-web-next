const { expect } = require('chai');

const Client = require('../../src/Client');

class PairingPage {
    constructor() {
        this.calls = [];
    }

    async evaluate(fn, ...args) {
        if (args.length <= 1) return false;
        this.calls.push(args);
        return 'ABCDEFGH';
    }

    async exposeFunction() {}
}

describe('Client.requestPairingCode defaults', function () {
    it('uses options.pairWithPhoneNumber when arguments are omitted', async function () {
        const client = new Client({
            pairWithPhoneNumber: {
                phoneNumber: '',
                showNotification: false,
                intervalMs: 45000,
            },
        });
        const page = new PairingPage();
        client.pupPage = page;

        const code = await client.requestPairingCode('12025550108');

        expect(code).to.equal('ABCDEFGH');
        expect(page.calls).to.deep.equal([['12025550108', false, 45000]]);
    });

    it('keeps explicit arguments ahead of configured defaults', async function () {
        const client = new Client({
            pairWithPhoneNumber: {
                phoneNumber: '',
                showNotification: false,
                intervalMs: 45000,
            },
        });
        const page = new PairingPage();
        client.pupPage = page;

        await client.requestPairingCode('12025550108', true, 90000);

        expect(page.calls).to.deep.equal([['12025550108', true, 90000]]);
    });

    it('falls back to safe defaults for invalid intervals', async function () {
        const client = new Client();
        const page = new PairingPage();
        client.pupPage = page;

        await client.requestPairingCode('12025550108', true, 0);
        await client.requestPairingCode('12025550108', true, -5);
        await client.requestPairingCode('12025550108', true, Number.NaN);

        expect(page.calls).to.deep.equal([
            ['12025550108', true, 180000],
            ['12025550108', true, 180000],
            ['12025550108', true, 180000],
        ]);
    });
});
