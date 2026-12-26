'use strict';

/* Require Optional Dependencies */
let fs;
let unzipper;
let archiver;
try {
    fs = require('fs-extra');
    unzipper = require('unzipper');
    archiver = require('archiver');
} catch {
    // The constructor reports a clear error when any of these is missing.
}

/**
 * Creates a zip archive. archiver 8 exposes the archive classes and is
 * ESM-only, while archiver 7 exposed a factory function.
 *
 * @returns {object} archiver instance
 */
function createZipArchive() {
    return typeof archiver.ZipArchive === 'function'
        ? new archiver.ZipArchive()
        : archiver('zip');
}

const path = require('path');
const { Events } = require('./../util/Constants');
const BaseAuthStrategy = require('./BaseAuthStrategy');

/**
 * Remote-based authentication
 * @param {object} options - options
 * @param {object} options.store - Remote database store instance
 * @param {string} options.clientId - Client id to distinguish instances if you are using multiple, otherwise keep null if you are using only one instance
 * @param {string} options.dataPath - Change the default path for saving session files, default is: "./.wwebjs_auth/"
 * @param {number} options.backupSyncIntervalMs - Sets the time interval for periodic session backups. Accepts values starting from 60000ms {1 minute}
 * @param {number} options.rmMaxRetries - Sets the maximum number of retries for removing the session directory
 */
class RemoteAuth extends BaseAuthStrategy {
    constructor({
        clientId,
        dataPath,
        store,
        backupSyncIntervalMs,
        rmMaxRetries,
    } = {}) {
        if (!fs || !unzipper || !archiver)
            throw new Error(
                'Optional Dependencies [fs-extra, unzipper, archiver] are required to use RemoteAuth. Make sure to run npm install correctly and remove the --no-optional flag',
            );
        super();

        const idRegex = /^[-_\w]+$/i;
        if (clientId && !idRegex.test(clientId)) {
            throw new Error(
                'Invalid clientId. Only alphanumeric characters, underscores and hyphens are allowed.',
            );
        }
        if (!backupSyncIntervalMs || backupSyncIntervalMs < 60000) {
            throw new Error(
                'Invalid backupSyncIntervalMs. Accepts values starting from 60000ms {1 minute}.',
            );
        }
        if (!store) throw new Error('Remote database store is required.');

        this.store = store;
        this.clientId = clientId;
        this.backupSyncIntervalMs = backupSyncIntervalMs;
        this.backupSync = null;
        this._backupInFlight = null;
        this._backupGeneration = 0;
        this._initialBackupTimer = null;
        this._initialBackupCancel = null;
        this.dataPath = path.resolve(dataPath || './.wwebjs_auth/');
        this.tempDir = `${this.dataPath}/wwebjs_temp_session_${this.clientId}`;
        this.requiredDirs = [
            'Default',
            'IndexedDB',
            'Local Storage',
        ]; /* => Required Files & Dirs in WWebJS to restore session */
        this.rmMaxRetries = rmMaxRetries ?? 4;
    }

    async beforeBrowserInitialized() {
        const puppeteerOpts = this.client.options.puppeteer;
        const sessionDirName = this.clientId
            ? `RemoteAuth-${this.clientId}`
            : 'RemoteAuth';
        const dirPath = path.join(this.dataPath, sessionDirName);

        if (
            puppeteerOpts.userDataDir &&
            path.resolve(puppeteerOpts.userDataDir) !== path.resolve(dirPath)
        ) {
            throw new Error(
                'RemoteAuth is not compatible with a user-supplied userDataDir.',
            );
        }

        this.userDataDir = dirPath;
        this.sessionName = sessionDirName;

        await this.extractRemoteSession();

        this.client.options.puppeteer = {
            ...puppeteerOpts,
            userDataDir: dirPath,
        };
    }

    async logout() {
        await this.disconnect();
    }

    async destroy() {
        this._stopBackupSync();
    }

    async disconnect() {
        this._stopBackupSync();
        await this.deleteRemoteSession();

        let pathExists = await this.isValidPath(this.userDataDir);
        if (pathExists) {
            await fs.promises
                .rm(this.userDataDir, {
                    recursive: true,
                    force: true,
                    maxRetries: this.rmMaxRetries,
                })
                .catch(() => {});
        }
    }

    async afterAuthReady() {
        this._stopBackupSync();
        const generation = this._backupGeneration;
        const sessionExists = await this.store.sessionExists({
            session: this.sessionName,
        });
        if (generation !== this._backupGeneration) return;
        if (!sessionExists) {
            await this._waitBeforeInitialBackup(
                60000,
            ); /* Initial delay sync required for session to be stable enough to recover */
            if (generation !== this._backupGeneration) return;
            if (this._backupInFlight) {
                await this._backupInFlight;
                if (generation !== this._backupGeneration) return;
            }
            await this.storeRemoteSession({ emit: true });
            if (generation !== this._backupGeneration) return;
        }
        this._startBackupSync(generation);
    }

    async storeRemoteSession(options) {
        const pathExists = await this.isValidPath(this.userDataDir);
        if (!pathExists) return;

        let compressedSessionPath;
        try {
            compressedSessionPath = await this.compressSession();
            await this.store.save({
                session: this.sessionName,
            });
            if (options && options.emit)
                this.client.emit(Events.REMOTE_SESSION_SAVED);
        } finally {
            const paths = [
                this.tempDir,
                ...(compressedSessionPath ? [compressedSessionPath] : []),
            ];
            await Promise.allSettled(
                paths.map((p) =>
                    fs.promises.rm(p, {
                        recursive: true,
                        force: true,
                        maxRetries: this.rmMaxRetries,
                    }),
                ),
            );
        }
    }

    async extractRemoteSession() {
        const pathExists = await this.isValidPath(this.userDataDir);
        const compressedSessionPath = path.join(
            this.dataPath,
            `${this.sessionName}.zip`,
        );
        const sessionExists = await this.store.sessionExists({
            session: this.sessionName,
        });
        if (pathExists) {
            await fs.promises
                .rm(this.userDataDir, {
                    recursive: true,
                    force: true,
                    maxRetries: this.rmMaxRetries,
                })
                .catch(() => {});
        }
        if (sessionExists) {
            await this.store.extract({
                session: this.sessionName,
                path: compressedSessionPath,
            });
            await this.unCompressSession(compressedSessionPath);
        } else {
            fs.mkdirSync(this.userDataDir, { recursive: true });
        }
    }

    async deleteRemoteSession() {
        const sessionExists = await this.store.sessionExists({
            session: this.sessionName,
        });
        if (sessionExists)
            await this.store.delete({ session: this.sessionName });
    }

    async compressSession() {
        const stageDefaultPath = path.join(this.tempDir, 'Default');
        const userDataDefaultPath = path.join(this.userDataDir, 'Default');

        await fs.emptyDir(stageDefaultPath);
        await this.copyByRequiredDirs(userDataDefaultPath, stageDefaultPath);

        const archive = createZipArchive();
        const outPath = path.join(this.dataPath, `${this.sessionName}.zip`);
        const out = fs.createWriteStream(outPath);

        await new Promise((resolve, reject) => {
            out.once('close', resolve);
            out.once('error', reject);
            archive.once('error', reject);

            archive.pipe(out);
            archive.directory(this.tempDir, false);
            archive.finalize();
        });
        return outPath;
    }

    async unCompressSession(compressedSessionPath) {
        const stream = fs.createReadStream(compressedSessionPath);
        const extract = unzipper.Extract({
            path: this.userDataDir,
            concurrency: 10,
        });
        let failed = false;
        try {
            await new Promise((resolve, reject) => {
                let settled = false;
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    reject(err);
                    stream.unpipe(extract);
                    stream.destroy();
                    extract.destroy();
                };
                stream.once('error', fail);
                extract.once('error', fail);
                extract.once('finish', () => {
                    if (settled) return;
                    settled = true;
                    resolve();
                });
                stream.pipe(extract);
            });
        } catch (err) {
            failed = true;
            throw err;
        } finally {
            await fs.promises
                .rm(compressedSessionPath, { force: true })
                .catch((cleanupError) => {
                    if (!failed) throw cleanupError;
                });
        }
    }

    async copyByRequiredDirs(from, to) {
        for (const d of this.requiredDirs) {
            const src = path.join(from, d);
            if (await this.isValidPath(src)) {
                const dest = path.join(to, path.basename(src));
                await fs.promises.cp(src, dest, {
                    recursive: true,
                    force: true,
                    errorOnExist: false,
                });
            }
        }
    }

    _stopBackupSync() {
        this._backupGeneration += 1;
        if (this.backupSync) {
            clearInterval(this.backupSync);
            this.backupSync = null;
        }
        if (this._initialBackupTimer) {
            clearTimeout(this._initialBackupTimer);
            this._initialBackupTimer = null;
        }
        if (this._initialBackupCancel) {
            const cancel = this._initialBackupCancel;
            this._initialBackupCancel = null;
            cancel();
        }
    }

    _waitBeforeInitialBackup(ms) {
        return new Promise((resolve) => {
            const finish = () => {
                if (this._initialBackupTimer) {
                    clearTimeout(this._initialBackupTimer);
                    this._initialBackupTimer = null;
                }
                if (this._initialBackupCancel === finish) {
                    this._initialBackupCancel = null;
                }
                resolve();
            };
            this._initialBackupCancel = finish;
            this._initialBackupTimer = setTimeout(finish, ms);
            if (typeof this._initialBackupTimer.unref === 'function') {
                this._initialBackupTimer.unref();
            }
        });
    }

    _startBackupSync(generation) {
        this.backupSync = setInterval(() => {
            if (generation !== this._backupGeneration) return;
            if (this._backupInFlight) return;
            const run = Promise.resolve()
                .then(() => this.storeRemoteSession())
                .catch(() => {
                    // A failed periodic backup must not crash the process;
                    // the next interval retries.
                })
                .finally(() => {
                    if (this._backupInFlight === run) {
                        this._backupInFlight = null;
                    }
                });
            this._backupInFlight = run;
        }, this.backupSyncIntervalMs);
        if (typeof this.backupSync.unref === 'function') {
            this.backupSync.unref();
        }
    }

    async isValidPath(path) {
        try {
            await fs.promises.access(path);
            return true;
        } catch {
            return false;
        }
    }

    async delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}

module.exports = RemoteAuth;
