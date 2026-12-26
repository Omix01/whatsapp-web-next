const { expect } = require('chai');
const EventEmitter = require('events');

const Client = require('../../src/Client');
const RemoteWebCache = require('../../src/webCache/RemoteWebCache');
const { VersionResolveError } = require('../../src/webCache/WebCache');
const { WhatsWebURL } = require('../../src/util/Constants');

class FakePage extends EventEmitter {
    async setRequestInterception(value) {
        this.interception = value;
    }
}

async function captureRejection(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    return null;
}

const originalFetch = global.fetch;
const originalConsoleError = console.error;

describe('RemoteWebCache', function () {
    afterEach(function () {
        global.fetch = originalFetch;
        console.error = originalConsoleError;
    });

    it('awaits the response text and returns the HTML string', async function () {
        let seenUrl = null;
        global.fetch = async (url) => {
            seenUrl = url;
            return {
                ok: true,
                text: async () => {
                    await Promise.resolve();
                    return '<html>remote snapshot</html>';
                },
            };
        };
        const cache = new RemoteWebCache({
            remotePath: 'https://example.invalid/html/{version}.html',
        });

        const result = await cache.resolve('2.3000.1-alpha');

        expect(seenUrl).to.equal(
            'https://example.invalid/html/2.3000.1-alpha.html',
        );
        expect(result).to.be.a('string');
        expect(result).to.equal('<html>remote snapshot</html>');
    });

    it('falls back to null on a non-OK response and throws when strict', async function () {
        global.fetch = async () => ({ ok: false, status: 404 });

        const lenient = new RemoteWebCache({
            remotePath: 'https://example.invalid/{version}.html',
        });
        expect(await lenient.resolve('2.3000.1')).to.equal(null);

        const strict = new RemoteWebCache({
            remotePath: 'https://example.invalid/{version}.html',
            strict: true,
        });
        const error = await captureRejection(strict.resolve('2.3000.1'));
        expect(error).to.be.instanceOf(VersionResolveError);
        expect(error.message).to.contain('2.3000.1');
    });

    it('times out slow remote fetches and falls back without logging raw errors', async function () {
        const logged = [];
        console.error = (...args) => logged.push(args);
        let seenSignal = null;
        global.fetch = (url, init) => {
            seenSignal = init && init.signal;
            return new Promise((resolve, reject) => {
                if (!seenSignal) return;
                if (seenSignal.aborted) {
                    reject(new Error('aborted'));
                    return;
                }
                seenSignal.addEventListener('abort', () => {
                    reject(new Error('aborted'));
                });
            });
        };
        const cache = new RemoteWebCache({
            remotePath: 'https://example.invalid/{version}.html',
            timeoutMs: 20,
        });

        await cache.resolve('2.3000.1');

        expect(seenSignal).to.not.equal(null);
        expect(seenSignal.aborted).to.equal(true);
        expect(logged).to.deep.equal([]);
    });

    it('serves the awaited remote HTML through Client.request interception', async function () {
        global.fetch = async () => ({
            ok: true,
            text: async () => {
                await Promise.resolve();
                return '<html>from remote</html>';
            },
        });
        const client = new Client({
            webVersion: '2.3000.1',
            webVersionCache: {
                type: 'remote',
                remotePath: 'https://example.invalid/{version}.html',
            },
        });
        client.pupPage = new FakePage();

        await client.initWebVersionCache();

        let responded;
        await client._webVersionCacheListener.handler({
            url: () => WhatsWebURL,
            respond: (response) => {
                responded = response;
            },
            continue: () => {
                throw new Error('should not continue');
            },
        });
        expect(responded).to.be.an('object');
        expect(responded.body).to.be.a('string');
        expect(responded.body).to.equal('<html>from remote</html>');
    });
});
