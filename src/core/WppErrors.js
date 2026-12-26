'use strict';

/**
 * Typed errors for the optional wa-js engine facade (`client.wpp`).
 *
 * Messages are sanitized before being stored so WhatsApp identifiers
 * (JIDs/LIDs or phone-number-like tokens) never end up in logs or issue
 * reports.
 */

const JID_PATTERN =
    /\b[0-9A-Za-z._:-]{1,64}@(?:c\.us|g\.us|s\.whatsapp\.net|broadcast|lid)\b/gi;
const BARE_NUMBER_PATTERN = /\b(?<![.\d])\+?\d{10,15}(?![.\d])\b/g;

/**
 * Replace WhatsApp identifiers in an error message with redaction markers.
 *
 * @param {unknown} value
 * @returns {string}
 */
function redactIdentifiers(value) {
    return String(value ?? '')
        .replace(JID_PATTERN, '[redacted-id]')
        .replace(BARE_NUMBER_PATTERN, '[redacted-number]');
}

/**
 * @typedef {Object} WppErrorOptions
 * @property {string} [code] - Error code override.
 * @property {*} [cause] - Underlying cause.
 * @property {string} [supportedRange] - Supported WhatsApp Web version range.
 * @property {string} [detectedVersion] - Detected WhatsApp Web version.
 */

class WppError extends Error {
    /**
     * @param {string} message - Error message; identifiers are redacted.
     * @param {WppErrorOptions} [options] - Error options.
     */
    constructor(message, options = {}) {
        const sanitized = redactIdentifiers(message);
        super(
            sanitized,
            options && options.cause !== undefined
                ? { cause: options.cause }
                : undefined,
        );
        this.name = new.target.name;
        this.code = options.code || 'WPP_ERROR';
    }
}

class WppUnavailableError extends WppError {
    /**
     * @param {string} [message] - Error message.
     * @param {WppErrorOptions} [options] - Error options.
     */
    constructor(
        message = 'The wa-js engine is not available. client.wpp requires the engine bundle to be loaded and ready.',
        options = {},
    ) {
        super(message, { ...options, code: options.code || 'WPP_UNAVAILABLE' });
    }
}

class WppVersionMismatchError extends WppError {
    /**
     * @param {string} [message] - Error message.
     * @param {WppErrorOptions} [options] - Error options and version gate details.
     */
    constructor(
        message = 'The running WhatsApp Web version is outside the wa-js engine supported range.',
        options = {},
    ) {
        super(message, {
            ...options,
            code: options.code || 'WPP_VERSION_MISMATCH',
        });
        this.supportedRange = options.supportedRange || null;
        this.detectedVersion = options.detectedVersion || null;
    }
}

class WppBridgeError extends WppError {
    /**
     * @param {string} [message] - Error message.
     * @param {WppErrorOptions} [options] - Error options.
     */
    constructor(message = 'The wa-js page bridge call failed.', options = {}) {
        super(message, { ...options, code: options.code || 'WPP_BRIDGE' });
    }
}

class WppSerializationError extends WppError {
    /**
     * @param {string} [message] - Error message.
     * @param {WppErrorOptions} [options] - Error options.
     */
    constructor(
        message = 'Arguments or results cannot cross the wa-js page bridge.',
        options = {},
    ) {
        super(message, {
            ...options,
            code: options.code || 'WPP_SERIALIZATION',
        });
    }
}

module.exports = {
    WppError,
    WppUnavailableError,
    WppVersionMismatchError,
    WppBridgeError,
    WppSerializationError,
    redactIdentifiers,
};
