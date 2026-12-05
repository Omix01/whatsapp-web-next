#!/usr/bin/env node
/**
 * Mirror the issue and pull request history of an upstream repository into this
 * one, one issue per upstream issue (pull requests become issues too, because
 * GitHub cannot copy a pull request between repositories).
 *
 * Usage:
 *   GITHUB_TOKEN=... node tools/import-upstream-history.mjs [options]
 *
 * Options:
 *   --limit=N        import at most N items (useful for a canary run)
 *   --dry-run        print what would happen without touching the API
 *   --delay=MS       pause between write requests (default 1100)
 *   --rollback       delete every issue in the target repo labelled "imported"
 *
 * Progress is checkpointed in %TEMP%/wwebjs-import/state.json, so an
 * interrupted or rate-limited run can simply be started again.
 *
 * Environment:
 *   GITHUB_TOKEN     token with issues write access to the target repository
 *   TARGET_REPO      defaults to Omix01/whatsapp-web-next
 *   SOURCE_REPO      defaults to wwebjs/whatsapp-web.js
 *   IMPORT_WORKDIR   defaults to <tmp>/wwebjs-import
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const API = 'https://api.github.com';
const SOURCE = process.env.SOURCE_REPO || 'wwebjs/whatsapp-web.js';
const TARGET = process.env.TARGET_REPO || 'Omix01/whatsapp-web-next';
const WORKDIR = process.env.IMPORT_WORKDIR || join(tmpdir(), 'wwebjs-import');
const TOKEN = process.env.GITHUB_TOKEN;

const args = new Map(
    process.argv
        .slice(2)
        .map((arg) => {
            const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
            return [key, value];
        })
        .map(([key, value]) => [key, value]),
);

const LIMIT = args.has('limit') ? Number(args.get('limit')) : Infinity;
const DRY_RUN = args.has('dry-run');
const DELAY = args.has('delay') ? Number(args.get('delay')) : 1100;
const ROLLBACK = args.has('rollback');

if (!TOKEN) {
    console.error('GITHUB_TOKEN is required.');
    process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(method, path, body) {
    let failures = 0;
    for (;;) {
        let response;
        try {
            response = await fetch(
                path.startsWith('http') ? path : `${API}${path}`,
                {
                    method,
                    headers: {
                        Authorization: `Bearer ${TOKEN}`,
                        Accept: 'application/vnd.github+json',
                        'X-GitHub-Api-Version': '2022-11-28',
                        'User-Agent': 'whatsapp-web-next-history-import',
                        ...(body ? { 'Content-Type': 'application/json' } : {}),
                    },
                    body: body ? JSON.stringify(body) : undefined,
                },
            );
        } catch (error) {
            failures++;
            if (failures > 8) throw error;
            const wait = Math.min(2 ** failures * 1000, 120_000);
            console.log(
                `  network error (${error.message}), retrying in ${Math.round(wait / 1000)}s`,
            );
            await sleep(wait);
            continue;
        }

        if (response.status === 204) return null;

        const text = await response.text();
        const payload = text ? JSON.parse(text) : null;

        if (response.ok) return payload;

        const retryAfter = Number(response.headers.get('retry-after'));
        const remaining = Number(response.headers.get('x-ratelimit-remaining'));
        const reset = Number(response.headers.get('x-ratelimit-reset'));

        // Rate limiting is expected during a bulk import: wait it out without
        // burning the retry budget, so a long hourly window cannot fail items.
        if (response.status === 403 || response.status === 429) {
            const wait = retryAfter
                ? retryAfter * 1000
                : remaining === 0 && reset
                  ? Math.max(reset * 1000 - Date.now(), 1000)
                  : 90_000;
            console.log(
                `  rate limited (${response.status}), waiting ${Math.round(wait / 1000)}s`,
            );
            await sleep(wait + 2000);
            continue;
        }

        if (response.status >= 500) {
            failures++;
            if (failures > 8)
                throw new Error(
                    `${method} ${path} -> ${response.status}: ${payload?.message ?? text}`,
                );
            const wait = Math.min(2 ** failures * 1000, 120_000);
            console.log(
                `  server error ${response.status}, retrying in ${Math.round(wait / 1000)}s`,
            );
            await sleep(wait);
            continue;
        }

        const error = new Error(
            `${method} ${path} -> ${response.status}: ${payload?.message ?? text}`,
        );
        error.status = response.status;
        error.payload = payload;
        throw error;
    }
}

const day = (value) => (value ? value.slice(0, 10) : 'an unknown date');

function buildTitle(item) {
    const kind = item.pull_request ? 'PR ' : '';
    const prefix = `[upstream ${kind}#${item.number}] `;
    const title = (item.title || 'Untitled').replace(/\s+/g, ' ').trim();
    return (prefix + title).slice(0, 250);
}

function buildBody(item) {
    const kind = item.pull_request ? 'pull request' : 'issue';
    const merged = item.pull_request?.merged_at
        ? `, merged ${day(item.pull_request.merged_at)}`
        : '';
    const author = item.user?.login
        ? `@${item.user.login}`
        : 'a since-deleted account';
    const original = item.body?.trim()
        ? item.body.trim()
        : '_No description was provided._';
    const truncated =
        original.length > 60_000
            ? `${original.slice(0, 60_000)}\n\n_(truncated)_`
            : original;

    return [
        truncated,
        '',
        '---',
        `_Imported from [\`${SOURCE}#${item.number}\`](${item.html_url}) (${kind}${merged}), originally opened by ${author} on ${day(item.created_at)}. Comments and review history remain on the original ${kind}._`,
    ].join('\n');
}

function stateReason(item) {
    if (item.state !== 'closed') return undefined;
    return item.state_reason === 'not_planned' ? 'not_planned' : 'completed';
}

function loadState(path) {
    if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'));
    return { labels: {}, created: {}, closed: {}, failed: {} };
}

function saveState(path, state) {
    writeFileSync(path, JSON.stringify(state, null, 1));
}

async function snapshot(file) {
    if (existsSync(file)) {
        console.log(`using cached snapshot ${file}`);
        return JSON.parse(readFileSync(file, 'utf8'));
    }

    console.log(`reading ${SOURCE} issue history`);
    const items = [];
    for (let page = 1; ; page++) {
        const batch = await api(
            'GET',
            `/repos/${SOURCE}/issues?state=all&sort=created&direction=asc&per_page=100&page=${page}`,
        );
        if (!batch.length) break;
        items.push(...batch);
        console.log(`  page ${page}: ${items.length} items`);
        if (batch.length < 100) break;
    }

    const unique = [
        ...new Map(items.map((item) => [item.number, item])).values(),
    ].sort((a, b) => a.number - b.number);
    writeFileSync(file, JSON.stringify(unique));
    console.log(`snapshot: ${unique.length} items`);
    return unique;
}

async function ensureLabels(items, state, statePath) {
    const wanted = new Map();
    for (const item of items) {
        for (const label of item.labels ?? []) {
            if (label?.name && label.name.length <= 50)
                wanted.set(label.name, label);
        }
    }
    wanted.set('imported', {
        name: 'imported',
        color: 'ededed',
        description: 'Mirrored from the upstream repository',
    });

    for (const [name, label] of wanted) {
        if (state.labels[name]) continue;
        if (DRY_RUN) {
            console.log(`  would create label ${name}`);
            state.labels[name] = 'dry-run';
            continue;
        }
        try {
            const created = await api('POST', `/repos/${TARGET}/labels`, {
                name,
                color: (label.color || 'ededed').slice(0, 6),
                description:
                    (label.description || '').slice(0, 100) || undefined,
            });
            state.labels[name] = created?.name ?? name;
            await sleep(DELAY);
        } catch (error) {
            if (error.status === 422) {
                state.labels[name] = name;
            } else {
                console.log(`  label ${name} failed: ${error.message}`);
            }
        }
        saveState(statePath, state);
    }
}

async function importItems(items, state, statePath) {
    const pending = items.filter((item) => !state.created[item.number]);
    const total = items.length;
    const started = Date.now();
    let done = 0;

    console.log(`${pending.length} of ${total} items still to create`);
    for (const item of pending) {
        if (done >= LIMIT) break;

        if (DRY_RUN) {
            console.log(`  would create ${buildTitle(item)}`);
            done++;
            continue;
        }

        const labels = [
            ...new Set([
                ...(item.labels ?? []).map((label) => label.name),
                'imported',
            ]),
        ].filter((name) => state.labels[name]);

        try {
            const created = await api('POST', `/repos/${TARGET}/issues`, {
                title: buildTitle(item),
                body: buildBody(item),
                labels,
            });
            state.created[item.number] = created.number;
            await sleep(DELAY);

            const reason = stateReason(item);
            if (reason) {
                await api(
                    'PATCH',
                    `/repos/${TARGET}/issues/${created.number}`,
                    {
                        state: 'closed',
                        state_reason: reason,
                    },
                );
                state.closed[item.number] = true;
                await sleep(DELAY);
            }
        } catch (error) {
            console.log(`  #${item.number} failed: ${error.message}`);
            state.failed[item.number] = error.message;
        }

        done++;
        saveState(statePath, state);
        if (done % 10 === 0 || done === pending.length) {
            const perItem = (Date.now() - started) / done;
            const left = Math.max(0, Math.min(pending.length, total) - done);
            const etaMinutes = Math.round((perItem * left) / 60000);
            console.log(
                `  ${Object.keys(state.created).length}/${total} created, ${Object.keys(state.failed).length} failed, ~${etaMinutes} min left`,
            );
        }
    }
}

async function closeMissing(items, state, statePath) {
    const toClose = items.filter(
        (item) =>
            item.state === 'closed' &&
            state.created[item.number] &&
            !state.closed[item.number],
    );
    if (!toClose.length) return;

    console.log(`${toClose.length} imported items still need to be closed`);
    for (const item of toClose) {
        if (DRY_RUN) continue;
        try {
            await api(
                'PATCH',
                `/repos/${TARGET}/issues/${state.created[item.number]}`,
                {
                    state: 'closed',
                    state_reason: stateReason(item),
                },
            );
            state.closed[item.number] = true;
        } catch (error) {
            console.log(`  close #${item.number} failed: ${error.message}`);
        }
        saveState(statePath, state);
        await sleep(DELAY);
    }
}

async function rollback() {
    console.log(`deleting every issue in ${TARGET} labelled "imported"`);
    const query = `repo:${TARGET} label:imported`;
    let deleted = 0;
    for (;;) {
        const found = await api(
            'GET',
            `/search/issues?q=${encodeURIComponent(query)}&per_page=100`,
        );
        if (!found.items?.length) break;

        for (const issue of found.items) {
            const result = await api('POST', '/graphql', {
                query: 'mutation($id: ID!) { deleteIssue(input: {issueId: $id}) { clientMutationId } }',
                variables: { id: issue.node_id },
            });
            if (result?.errors?.length)
                console.log(
                    `  delete #${issue.number}: ${result.errors[0].message}`,
                );
            else deleted++;
            await sleep(DELAY);
        }
        if (deleted % 100 === 0) console.log(`  deleted ${deleted}`);
    }
    console.log(`deleted ${deleted} issues`);
}

async function main() {
    mkdirSync(WORKDIR, { recursive: true });
    const statePath = join(WORKDIR, 'state.json');
    const snapshotPath = join(WORKDIR, 'snapshot.json');

    if (ROLLBACK) {
        await rollback();
        return;
    }

    const items = await snapshot(snapshotPath);
    const state = loadState(statePath);

    await ensureLabels(items, state, statePath);
    saveState(statePath, state);

    await importItems(items, state, statePath);
    await closeMissing(items, state, statePath);

    const created = Object.keys(state.created).length;
    const failed = Object.keys(state.failed).length;
    console.log(`done: ${created}/${items.length} created, ${failed} failed`);
    if (failed) {
        console.log(
            'rerun the same command to retry failures; state is kept in ' +
                statePath,
        );
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
