const { WebCache, VersionResolveError } = require('./WebCache');

const DEFAULT_TIMEOUT_MS = 15000;

/**
 * RemoteWebCache - Fetches a WhatsApp Web version index from a remote server
 * @param {object} options - options
 * @param {string} options.remotePath - Endpoint that should be used to fetch the version index. Use {version} as a placeholder for the version number.
 * @param {boolean} options.strict - If true, will throw an error if the requested version can't be fetched. If false, will resolve to the latest version. Defaults to false.
 * @param {number} options.timeoutMs - Request timeout in milliseconds. Defaults to 15000.
 */
class RemoteWebCache extends WebCache {
    constructor(options = {}) {
        super();

        if (!options.remotePath)
            throw new Error(
                'webVersionCache.remotePath is required when using the remote cache',
            );
        this.remotePath = options.remotePath;
        this.strict = options.strict || false;
        const timeoutMs = Number(options.timeoutMs);
        this.timeoutMs =
            Number.isFinite(timeoutMs) && timeoutMs > 0
                ? timeoutMs
                : DEFAULT_TIMEOUT_MS;
    }

    async resolve(version) {
        const remotePath = this.remotePath.replace('{version}', version);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const cachedRes = await fetch(remotePath, {
                signal: controller.signal,
            });
            if (cachedRes.ok) {
                return await cachedRes.text();
            }
        } catch (ignoredError) {
            // Fall back silently: request URLs may carry private mirrors/tokens.
        } finally {
            clearTimeout(timer);
        }

        if (this.strict)
            throw new VersionResolveError(
                `Couldn't load version ${version} from the remote cache`,
            );
        return null;
    }

    async persist() {
        // Nothing to do here
    }
}

module.exports = RemoteWebCache;
