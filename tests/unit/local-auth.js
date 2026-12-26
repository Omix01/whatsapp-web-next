const { expect } = require('chai');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LocalAuth = require('../../src/authStrategies/LocalAuth');

describe('LocalAuth.logout', function () {
    it('propagates filesystem errors without wrapping them', async function () {
        const workspace = fs.mkdtempSync(
            path.join(os.tmpdir(), 'wwebjs-local-auth-'),
        );
        const originalRm = fs.promises.rm;
        try {
            const auth = new LocalAuth({
                clientId: 'unit',
                dataPath: workspace,
            });
            auth.userDataDir = path.join(workspace, 'session-unit');
            const cause = Object.assign(new Error('session is busy'), {
                code: 'EBUSY',
            });
            fs.promises.rm = async () => {
                throw cause;
            };

            let rejection;
            try {
                await auth.logout();
            } catch (error) {
                rejection = error;
            }

            expect(rejection).to.equal(cause);
            expect(rejection.code).to.equal('EBUSY');
        } finally {
            fs.promises.rm = originalRm;
            fs.rmSync(workspace, { recursive: true, force: true });
        }
    });
});
