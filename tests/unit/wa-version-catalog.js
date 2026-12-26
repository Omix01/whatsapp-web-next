const { expect } = require('chai');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    applyPinUpdate,
    buildSnapshotUrls,
    compareWaVersions,
    fetchCatalog,
    indexCatalog,
    parseCatalogText,
    parseWaVersion,
    readPinState,
    toPinVersion,
    writeGithubOutputs,
} = require('../../tools/version-checker/lib/wa-version.cjs');

const FIXTURE = path.join(
    __dirname,
    '..',
    'fixtures',
    'wa-version-catalog.json',
);

describe('wa-version catalog adapter', function () {
    describe('version parsing and ordering', function () {
        it('parses base and prerelease versions', function () {
            expect(parseWaVersion('2.3000.1017054665')).to.deep.equal({
                version: '2.3000.1017054665',
                baseVersion: '2.3000.1017054665',
                parts: [2, 3000, 1017054665],
                prerelease: null,
            });
            expect(parseWaVersion('2.3000.1017054665-alpha')).to.include({
                version: '2.3000.1017054665-alpha',
                baseVersion: '2.3000.1017054665',
                prerelease: 'alpha',
            });
        });

        it('rejects malformed versions', function () {
            for (const value of ['', '2.3000', 'v2.x.1', '2.3000.1.2', null]) {
                expect(() => parseWaVersion(value)).to.throw(
                    /WhatsApp Web version/,
                );
            }
        });

        it('normalizes catalog prereleases to the base pin convention', function () {
            expect(toPinVersion('2.3000.1060835689-alpha')).to.equal(
                '2.3000.1060835689',
            );
            expect(toPinVersion('2.3000.1060835689-beta')).to.equal(
                '2.3000.1060835689',
            );
        });

        it('orders versions numerically with prereleases before stable', function () {
            expect(
                compareWaVersions('2.3000.1017054665', '2.3000.1016590837'),
            ).to.be.greaterThan(0);
            expect(
                compareWaVersions(
                    '2.3000.1017054665-alpha',
                    '2.3000.1017054665',
                ),
            ).to.be.lessThan(0);
            expect(
                compareWaVersions(
                    '2.3000.1017054665-alpha',
                    '2.3000.1017054665-alpha',
                ),
            ).to.equal(0);
        });
    });

    describe('snapshot URLs', function () {
        it('builds raw GitHub and jsDelivr URLs for a catalog entry', function () {
            const urls = buildSnapshotUrls('2.3000.1060835689-alpha');
            expect(urls).to.have.length(2);
            expect(urls[0]).to.equal(
                'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.3000.1060835689-alpha.html',
            );
            expect(urls[1]).to.equal(
                'https://cdn.jsdelivr.net/gh/wppconnect-team/wa-version@main/html/2.3000.1060835689-alpha.html',
            );
        });
    });

    describe('catalog indexing', function () {
        it('indexes the fixture and selects the newest entry', function () {
            const text = fs.readFileSync(FIXTURE, 'utf8');
            const catalog = parseCatalogText(text, { source: 'fixture' });
            expect(catalog.versionCount).to.equal(2);
            expect(catalog.source).to.equal('fixture');
            expect(catalog.latest.version).to.equal('2.3000.1017054665-alpha');
            expect(catalog.latest.baseVersion).to.equal('2.3000.1017054665');
            expect(catalog.latest.released).to.equal(
                '2026-11-01T10:00:00.000Z',
            );
            expect(catalog.latest.snapshotUrl).to.contain(
                '/html/2.3000.1017054665-alpha.html',
            );
        });

        it('throws on empty or duplicate catalogs', function () {
            expect(() => indexCatalog({ versions: [] })).to.throw(
                /no versions array/,
            );
            expect(() =>
                indexCatalog({
                    versions: [
                        { version: '2.3000.1-alpha' },
                        { version: '2.3000.1-alpha' },
                    ],
                }),
            ).to.throw(/duplicate version/);
        });
    });

    describe('catalog fetching', function () {
        it('reads a local catalog file without network access', async function () {
            const catalog = await fetchCatalog({ catalogSource: FIXTURE });
            expect(catalog.versionCount).to.equal(2);
            expect(catalog.latest.baseVersion).to.equal('2.3000.1017054665');
        });

        it('fails with source details when the catalog is missing', async function () {
            let error;
            try {
                await fetchCatalog({
                    catalogSource: path.join(FIXTURE, 'nope'),
                });
            } catch (caught) {
                error = caught;
            }
            expect(error).to.be.instanceOf(Error);
            expect(error.message).to.contain(
                'Unable to load wa-version catalog',
            );
        });
    });

    describe('pin updates', function () {
        let root;

        beforeEach(function () {
            root = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-wa-version-'));
            fs.mkdirSync(path.join(root, 'src', 'util'), { recursive: true });
            fs.mkdirSync(path.join(root, 'tools', 'version-checker'), {
                recursive: true,
            });
            fs.writeFileSync(
                path.join(root, 'src', 'util', 'Constants.js'),
                "const DefaultOptions = { webVersion: '2.3000.1', other: 1 };\n",
                'utf8',
            );
            fs.writeFileSync(
                path.join(root, 'README.md'),
                'Pinned WhatsApp Web: 2.3000.1\n',
                'utf8',
            );
            fs.writeFileSync(
                path.join(root, 'tools', 'version-checker', '.version'),
                '2.3000.1',
                'utf8',
            );
        });

        afterEach(function () {
            fs.rmSync(root, { recursive: true, force: true });
        });

        it('reads the pin state from Constants.js and .version', function () {
            const state = readPinState(root);
            expect(state).to.deep.equal({
                constantsPin: '2.3000.1',
                versionFilePin: '2.3000.1',
                inSync: true,
            });
        });

        it('updates Constants.js, README.md, migration docs and .version', function () {
            fs.mkdirSync(path.join(root, 'site', 'migrate'), {
                recursive: true,
            });
            fs.writeFileSync(
                path.join(root, 'site', 'migrate', 'whatsapp-web-js.md'),
                "Pin `2.3000.1` maps to `2.3000.1-alpha`.\nwebVersion: '2.3000.1',\n",
                'utf8',
            );
            const result = applyPinUpdate({
                root,
                fromVersion: '2.3000.1',
                toVersion: '2.3000.2-alpha',
            });
            expect(result.toVersion).to.equal('2.3000.2');
            expect(result.changed).to.have.members([
                'src/util/Constants.js',
                'README.md',
                'site/migrate/whatsapp-web-js.md',
                'tools/version-checker/.version',
            ]);
            expect(
                fs.readFileSync(
                    path.join(root, 'src', 'util', 'Constants.js'),
                    'utf8',
                ),
            ).to.contain("webVersion: '2.3000.2'");
            expect(
                fs.readFileSync(path.join(root, 'README.md'), 'utf8'),
            ).to.equal('Pinned WhatsApp Web: 2.3000.2\n');
            expect(
                fs.readFileSync(
                    path.join(root, 'site', 'migrate', 'whatsapp-web-js.md'),
                    'utf8',
                ),
            ).to.equal(
                "Pin `2.3000.2` maps to `2.3000.2-alpha`.\nwebVersion: '2.3000.2',\n",
            );
            expect(
                fs.readFileSync(
                    path.join(root, 'tools', 'version-checker', '.version'),
                    'utf8',
                ),
            ).to.equal('2.3000.2');
        });

        it('is idempotent when the target pin is already applied', function () {
            applyPinUpdate({
                root,
                fromVersion: '2.3000.1',
                toVersion: '2.3000.2',
            });
            const second = applyPinUpdate({
                root,
                fromVersion: '2.3000.1',
                toVersion: '2.3000.2',
            });
            expect(second.changed).to.deep.equal([]);
        });

        it('fails when no expected pin exists', function () {
            expect(() =>
                applyPinUpdate({
                    root,
                    fromVersion: '2.3000.999',
                    toVersion: '2.3000.2',
                }),
            ).to.throw(/Could not find webVersion/);
        });
    });

    describe('GitHub outputs', function () {
        it('writes single-line outputs and rejects multi-line values', function () {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wwjs-gho-'));
            const outputPath = path.join(dir, 'output');
            const previous = process.env.GITHUB_OUTPUT;
            try {
                process.env.GITHUB_OUTPUT = outputPath;
                expect(
                    writeGithubOutputs({
                        wa_version: '2.3000.2',
                        wa_changed: 'true',
                    }),
                ).to.equal(true);
                expect(fs.readFileSync(outputPath, 'utf8')).to.equal(
                    'wa_version=2.3000.2\nwa_changed=true\n',
                );
                expect(() =>
                    writeGithubOutputs({ bad: 'two\nlines' }),
                ).to.throw(/single-line/);
            } finally {
                if (previous === undefined) delete process.env.GITHUB_OUTPUT;
                else process.env.GITHUB_OUTPUT = previous;
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    });
});
