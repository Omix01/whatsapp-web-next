const { expect } = require('chai');

const {
    exposeFunctionIfAbsent,
    prefetchExposedFunctions,
} = require('../../src/util/Puppeteer');

function createPage(existing = []) {
    const present = new Set(existing);
    return {
        present,
        evaluateCalls: [],
        exposeCalls: [],
        exposeErrors: [],
        async evaluate(fn, ...args) {
            this.evaluateCalls.push(args);
            const source = Function.prototype.toString.call(fn);
            if (source.includes('names.map')) {
                return args[0].map((name) => present.has(name));
            }
            if (source.includes('window[name]')) {
                return present.has(args[0]);
            }
            return undefined;
        },
        async exposeFunction(name) {
            this.exposeCalls.push(name);
            const error = this.exposeErrors.shift();
            if (error) throw error;
            if (present.has(name)) {
                throw new Error(`Failed to add page binding ${name}`);
            }
            present.add(name);
        },
    };
}

describe('Puppeteer exposed function cache', function () {
    it('checks several bindings in one evaluate and skips cached exposures', async function () {
        const page = createPage(['existing']);
        await prefetchExposedFunctions(page, ['existing', 'first', 'second']);

        expect(page.evaluateCalls).to.deep.equal([
            [['existing', 'first', 'second']],
        ]);

        await exposeFunctionIfAbsent(page, 'existing', () => {});
        await exposeFunctionIfAbsent(page, 'first', () => {});
        await exposeFunctionIfAbsent(page, 'second', () => {});

        expect(page.exposeCalls).to.deep.equal(['first', 'second']);
        expect(page.evaluateCalls).to.have.length(1);

        await exposeFunctionIfAbsent(page, 'first', () => {});
        expect(page.exposeCalls).to.have.length(2);
        expect(page.evaluateCalls).to.have.length(1);

        await prefetchExposedFunctions(page, ['first', 'third']);
        expect(page.evaluateCalls).to.have.length(2);
        expect(page.evaluateCalls[1]).to.deep.equal([['third']]);
    });

    it('caches single binding checks and skips already-present globals', async function () {
        const page = createPage(['preexisting']);

        await exposeFunctionIfAbsent(page, 'preexisting', () => {});
        await exposeFunctionIfAbsent(page, 'preexisting', () => {});
        expect(page.evaluateCalls).to.have.length(1);
        expect(page.exposeCalls).to.deep.equal([]);

        await exposeFunctionIfAbsent(page, 'created', () => {});
        await exposeFunctionIfAbsent(page, 'created', () => {});
        expect(page.evaluateCalls).to.have.length(2);
        expect(page.exposeCalls).to.deep.equal(['created']);
    });

    it('does not cache a prefetch result that is not an array', async function () {
        const page = createPage();
        page.evaluate = async function (fn, ...args) {
            page.evaluateCalls.push(args);
            const source = Function.prototype.toString.call(fn);
            if (source.includes('names.map')) return undefined;
            return false;
        };

        await prefetchExposedFunctions(page, ['late']);
        expect(page.evaluateCalls).to.have.length(1);

        await exposeFunctionIfAbsent(page, 'late', () => {});
        expect(page.evaluateCalls).to.have.length(2);
        expect(page.exposeCalls).to.deep.equal(['late']);
    });

    it('clears a cached absence when exposing the function fails', async function () {
        const page = createPage();
        page.exposeErrors.push(new Error('transient failure'));

        await prefetchExposedFunctions(page, ['flaky']);
        expect(page.evaluateCalls).to.have.length(1);

        let error;
        try {
            await exposeFunctionIfAbsent(page, 'flaky', () => {});
        } catch (caught) {
            error = caught;
        }
        expect(error).to.be.an('error');
        expect(error.message).to.equal('transient failure');

        await exposeFunctionIfAbsent(page, 'flaky', () => {});
        await exposeFunctionIfAbsent(page, 'flaky', () => {});
        expect(page.evaluateCalls).to.have.length(2);
        expect(page.exposeCalls).to.deep.equal(['flaky', 'flaky']);
        expect(page.present.has('flaky')).to.equal(true);
    });
});
