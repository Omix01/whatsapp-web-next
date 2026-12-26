'use strict';

/**
 * Parse the wa-js compatibility metadata (ignore lists, lazy module map,
 * known module ids, conditional optional bindings) directly from the source
 * files with the TypeScript AST. No hardcoded copies of those lists live here,
 * so the classifier always follows the checkout's current state.
 *
 * Adapted from wppconnect-team/wa-js `tools/autoheal` (PR #3886, Apache-2.0).
 * A wa-js checkout is located from an explicit path, the `WA_JS_ROOT`
 * environment variable, or a `wa-js/` directory at the repository root.
 */

const fs = require('fs');
const path = require('path');

const WORKSPACE_ROOT = path.resolve(__dirname, '../../..');
const METADATA_FILES = [
    'src/tools/updateModuleID.ts',
    'src/loader/blacklist.ts',
    'src/loader/lazyModules.ts',
    'src/loader/knownModuleIds.ts',
    'src/tools/textStatusCompatibility.ts',
];

function isWaJsRoot(dir) {
    if (!dir || typeof dir !== 'string') return false;
    const root = path.resolve(dir);
    return METADATA_FILES.every((rel) => fs.existsSync(path.join(root, rel)));
}

function resolveRepoRoot(explicit) {
    const candidates = [
        explicit,
        process.env.WA_JS_ROOT,
        path.join(WORKSPACE_ROOT, 'wa-js'),
        WORKSPACE_ROOT,
    ].filter((candidate) => typeof candidate === 'string' && candidate.trim());
    for (const candidate of candidates) {
        if (isWaJsRoot(candidate)) return path.resolve(candidate);
    }
    throw new Error(
        'Cannot locate a wa-js checkout. Pass --wa-js <path>, set WA_JS_ROOT, ' +
            'or clone wa-js into ' +
            path.join(WORKSPACE_ROOT, 'wa-js') +
            '.',
    );
}

function loadTypeScript(repoRoot) {
    const candidates = [];
    if (repoRoot) {
        candidates.push(path.join(repoRoot, 'node_modules', 'typescript'));
    }
    candidates.push(
        path.join(WORKSPACE_ROOT, 'node_modules', 'typescript'),
        'typescript',
    );
    for (const candidate of candidates) {
        try {
            return require(candidate);
        } catch (ignoredError) {
            // try next candidate
        }
    }
    throw new Error(
        'Cannot find typescript (looked in the wa-js checkout and this repository)',
    );
}

function cleanComment(text) {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.slice(2, -2))
        .replace(/^\s*\/\/\s?/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function leadingComment(sf, node) {
    const text = sf.text.slice(node.getFullStart(), node.getStart(sf));
    const cleaned = cleanComment(text);
    return cleaned || null;
}

function findVariableDeclaration(sf, ts, varName) {
    let found = null;
    const visit = (node) => {
        if (
            !found &&
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.name.text === varName
        ) {
            found = node;
            return;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
}

function unwrapArrayLiteral(ts, init) {
    if (!init) return null;
    if (ts.isArrayLiteralExpression(init)) return init;
    if (ts.isNewExpression(init) && init.arguments && init.arguments.length) {
        const arg = init.arguments[0];
        if (ts.isArrayLiteralExpression(arg)) return arg;
    }
    return null;
}

function parseStringArrayVar(sf, ts, varName) {
    const decl = findVariableDeclaration(sf, ts, varName);
    if (!decl) return [];
    const arr = unwrapArrayLiteral(ts, decl.initializer);
    if (!arr) return [];
    const items = [];
    for (const el of arr.elements) {
        if (!ts.isStringLiteral(el)) continue;
        items.push({ name: el.text, reason: leadingComment(sf, el) });
    }
    return items;
}

function parseObjectProperties(sf, ts, varName) {
    const decl = findVariableDeclaration(sf, ts, varName);
    if (!decl || !decl.initializer) return [];
    if (!ts.isObjectLiteralExpression(decl.initializer)) return [];
    return decl.initializer.properties.filter(ts.isPropertyAssignment);
}

function propertyName(sf, p) {
    return p.name.getText(sf).replace(/^['"]|['"]$/g, '');
}

function parseLazyModules(sf, ts) {
    const lazy = {};
    for (const prop of parseObjectProperties(sf, ts, 'LAZY_MODULES')) {
        const id = propertyName(sf, prop);
        if (!ts.isObjectLiteralExpression(prop.initializer)) continue;
        const entry = {
            id,
            components: [],
            resources: [],
            pattern: null,
            reason: leadingComment(sf, prop),
        };
        for (const field of prop.initializer.properties) {
            if (!ts.isPropertyAssignment(field)) continue;
            const key = propertyName(sf, field);
            if (
                (key === 'components' || key === 'resources') &&
                ts.isArrayLiteralExpression(field.initializer)
            ) {
                entry[key] = field.initializer.elements
                    .filter(ts.isStringLiteral)
                    .map((e) => e.text);
            } else if (
                key === 'pattern' &&
                ts.isRegularExpressionLiteral(field.initializer)
            ) {
                const raw = field.initializer.getText(sf);
                const last = raw.lastIndexOf('/');
                entry.pattern = {
                    source: raw.slice(1, last),
                    flags: raw.slice(last + 1),
                    raw,
                };
            }
        }
        lazy[id] = entry;
    }
    return lazy;
}

function parseKnownModuleIds(sf, ts) {
    const known = {};
    for (const prop of parseObjectProperties(sf, ts, 'KNOWN_MODULE_IDS')) {
        const name = propertyName(sf, prop);
        if (ts.isStringLiteral(prop.initializer)) {
            known[name] = prop.initializer.text;
        }
    }
    return known;
}

function collectStringLiterals(ts, node, out) {
    if (ts.isStringLiteral(node)) {
        out.push(node.text);
        return;
    }
    ts.forEachChild(node, (child) => collectStringLiterals(ts, child, out));
}

function parseOptionalBindings(sf, ts) {
    const out = [];
    let found = false;
    const visit = (node) => {
        if (
            !found &&
            ts.isPropertyAssignment(node) &&
            propertyName(sf, node) === 'optionalBindings'
        ) {
            found = true;
            collectStringLiterals(ts, node.initializer, out);
            return;
        }
        if (!found) ts.forEachChild(node, visit);
    };
    visit(sf);
    return [...new Set(out)];
}

function parseSourceFile(repoRoot, ts, relPath) {
    const abs = path.join(repoRoot, relPath);
    const text = fs.readFileSync(abs, 'utf8');
    return ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true);
}

function loadModel(repoRoot) {
    const root = resolveRepoRoot(repoRoot);
    const ts = loadTypeScript(root);

    const updateSf = parseSourceFile(root, ts, 'src/tools/updateModuleID.ts');
    const blacklistSf = parseSourceFile(root, ts, 'src/loader/blacklist.ts');
    const lazySf = parseSourceFile(root, ts, 'src/loader/lazyModules.ts');
    const knownSf = parseSourceFile(root, ts, 'src/loader/knownModuleIds.ts');
    const textStatusSf = parseSourceFile(
        root,
        ts,
        'src/tools/textStatusCompatibility.ts',
    );

    const ciIgnore = parseStringArrayVar(updateSf, ts, 'ignoreFailModules');
    const runtimeIgnore = parseStringArrayVar(
        blacklistSf,
        ts,
        'IGNORE_FAIL_MODULES',
    );
    const lazy = parseLazyModules(lazySf, ts);
    const known = parseKnownModuleIds(knownSf, ts);
    const optionalBindings = parseOptionalBindings(textStatusSf, ts);

    return {
        repoRoot: root,
        parsedAt: new Date().toISOString(),
        ciIgnore,
        runtimeIgnore,
        lazy,
        known,
        optionalBindings,
    };
}

module.exports = {
    WORKSPACE_ROOT,
    METADATA_FILES,
    isWaJsRoot,
    resolveRepoRoot,
    loadModel,
    loadTypeScript,
    parseLazyModules,
    parseKnownModuleIds,
    parseOptionalBindings,
    parseStringArrayVar,
    cleanComment,
    leadingComment,
    findVariableDeclaration,
};
