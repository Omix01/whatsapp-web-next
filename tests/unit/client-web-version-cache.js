const { expect } = require('chai');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const Client = require('../../src/Client');
const { WhatsWebURL } = require('../../src/util/Constants');

class FakePage extends EventEmitter {
    constructor() {
        super();
        this.interception = false;
    }

    async setRequestInterception(value) {
        this.interception = value;
    }
}

describe('Client web version cache listeners', function () {
    let cacheDir;

    beforeEach(function () {
        cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-webcache-'));
    });

    afterEach(function () {
        fs.rmSync(cacheDir, { recursive: true, force: true });
    });

    function createClient(version) {
        const client = new Client({
            webVersion: version,
            webVersionCache: { type: 'local', path: cacheDir },
        });
        client.pupPage = new FakePage();
        return client;
    }

    it('registers one request handler on a cache hit and replaces it on re-init', async function () {
        fs.writeFileSync(
            path.join(cacheDir, 'cached.html'),
            '<html>cached</html>',
        );
        const client = createClient('cached');
        const page = client.pupPage;

        await client.initWebVersionCache();
        const firstHandler = page.listeners('request')[0];
        expect(firstHandler).to.be.a('function');
        expect(page.listeners('request')).to.have.length(1);
        expect(page.listeners('response')).to.have.length(0);
        expect(page.interception).to.equal(true);

        await client.initWebVersionCache();
        expect(page.listeners('request')).to.have.length(1);
        expect(page.listeners('request')[0]).to.not.equal(firstHandler);
        expect(page.listeners('request')[0]).to.equal(
            client._webVersionCacheListener.handler,
        );

        let responded;
        let continued = 0;
        await client._webVersionCacheListener.handler({
            url: () => WhatsWebURL,
            respond: (response) => {
                responded = response;
            },
            continue: () => {
                continued++;
            },
        });
        expect(responded).to.deep.equal({
            status: 200,
            contentType: 'text/html',
            body: '<html>cached</html>',
        });
        expect(continued).to.equal(0);

        await client._webVersionCacheListener.handler({
            url: () => 'https://example.invalid/',
            respond: () => {
                throw new Error('should not respond');
            },
            continue: () => {
                continued++;
            },
        });
        expect(continued).to.equal(1);
    });

    it('removes the request handler and registers a response handler after a cache miss', async function () {
        fs.writeFileSync(
            path.join(cacheDir, 'cached.html'),
            '<html>cached</html>',
        );
        const client = createClient('cached');
        const page = client.pupPage;

        await client.initWebVersionCache();
        expect(page.listeners('request')).to.have.length(1);

        client.options.webVersion = 'missing';
        await client.initWebVersionCache();

        expect(page.listeners('request')).to.have.length(0);
        expect(page.listeners('response')).to.have.length(1);
        expect(page.interception).to.equal(false);
        expect(client.currentIndexHtml).to.equal(null);

        await client._webVersionCacheListener.handler({
            ok: () => true,
            url: () => WhatsWebURL,
            text: async () => '<html>fresh</html>',
        });
        expect(client.currentIndexHtml).to.equal('<html>fresh</html>');
    });

    it('detaches from the previous page and cleans up on destroy', async function () {
        fs.writeFileSync(
            path.join(cacheDir, 'cached.html'),
            '<html>cached</html>',
        );
        const client = createClient('cached');
        const firstPage = client.pupPage;

        await client.initWebVersionCache();
        expect(firstPage.listeners('request')).to.have.length(1);

        const secondPage = new FakePage();
        client.pupPage = secondPage;
        await client.initWebVersionCache();
        expect(firstPage.listeners('request')).to.have.length(0);
        expect(secondPage.listeners('request')).to.have.length(1);

        await client.destroy();
        expect(secondPage.listeners('request')).to.have.length(0);
        expect(client._webVersionCacheListener).to.equal(null);

        await client.destroy();
        expect(client._webVersionCacheListener).to.equal(null);
    });

    it('falls back to removeListener when the page has no off method', async function () {
        const client = createClient('missing');
        const page = new FakePage();
        page.off = undefined;
        client.pupPage = page;

        await client.initWebVersionCache();
        expect(page.listeners('response')).to.have.length(1);

        await client.destroy();
        expect(page.listeners('response')).to.have.length(0);
    });

    it('treats a disabled webVersionCache option as no cache', async function () {
        const client = new Client({ webVersionCache: false });
        const page = new FakePage();
        client.pupPage = page;

        await client.initWebVersionCache();

        expect(page.listeners('response')).to.have.length(1);
        expect(page.listeners('request')).to.have.length(0);
    });

    it('delegates snapshot persistence to the configured cache type', async function () {
        const WebCacheFactory = require('../../src/webCache/WebCacheFactory');
        const original = WebCacheFactory.createWebCache;
        const calls = [];
        WebCacheFactory.createWebCache = (type, options) => {
            calls.push({ type, options });
            return {
                persist: async (html, version) => {
                    calls.push({ html, version });
                },
            };
        };
        try {
            const client = new Client({
                webVersionCache: {
                    type: 'remote',
                    remotePath: 'https://example.invalid/{version}.html',
                    timeoutMs: 25,
                },
            });
            client.currentIndexHtml = '<html>fresh</html>';

            await client._persistWebVersionCache('2.3000.1');

            expect(calls[0].type).to.equal('remote');
            expect(calls[0].options).to.deep.equal({
                remotePath: 'https://example.invalid/{version}.html',
                timeoutMs: 25,
            });
            expect(calls[1]).to.deep.equal({
                html: '<html>fresh</html>',
                version: '2.3000.1',
            });
        } finally {
            WebCacheFactory.createWebCache = original;
        }
    });

    it('skips snapshot persistence when no live HTML was captured', async function () {
        const client = new Client({
            webVersionCache: { type: 'local', path: cacheDir },
        });
        await client._persistWebVersionCache('2.3000.1');
        expect(fs.existsSync(path.join(cacheDir, '2.3000.1.html'))).to.equal(
            false,
        );
    });

    it('ignores stale cache handlers after they are replaced', async function () {
        fs.writeFileSync(
            path.join(cacheDir, 'cached.html'),
            '<html>cached</html>',
        );
        const client = createClient('cached');
        await client.initWebVersionCache();
        const staleRequestHandler = client._webVersionCacheListener.handler;

        client.options.webVersion = 'missing';
        await client.initWebVersionCache();
        let responded = 0;
        let continued = 0;
        let threw = false;
        try {
            await staleRequestHandler({
                url: () => WhatsWebURL,
                respond: async () => {
                    responded += 1;
                },
                continue: async () => {
                    continued += 1;
                },
            });
        } catch (ignoredError) {
            threw = true;
        }

        expect(threw).to.equal(false);
        expect(responded).to.equal(0);
        expect(continued).to.equal(0);
    });

    it('contains async request and response failures from closed pages', async function () {
        fs.writeFileSync(
            path.join(cacheDir, 'cached.html'),
            '<html>cached</html>',
        );
        const client = createClient('cached');
        await client.initWebVersionCache();
        const requestHandler = client._webVersionCacheListener.handler;

        let threw = false;
        try {
            await requestHandler({
                url: () => WhatsWebURL,
                respond: async () => {
                    throw new Error('page closed');
                },
            });
            await requestHandler({
                url: () => 'https://example.invalid/',
                continue: async () => {
                    throw new Error('page closed');
                },
            });
        } catch (ignoredError) {
            threw = true;
        }
        expect(threw).to.equal(false);

        client.options.webVersion = 'missing';
        await client.initWebVersionCache();
        const responseHandler = client._webVersionCacheListener.handler;
        try {
            await responseHandler({
                ok: () => true,
                url: () => WhatsWebURL,
                text: async () => {
                    throw new Error('page closed');
                },
            });
        } catch (ignoredError) {
            threw = true;
        }
        expect(threw).to.equal(false);
        expect(client.currentIndexHtml).to.equal(null);
    });
});
