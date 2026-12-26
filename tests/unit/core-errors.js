const { expect } = require('chai');

const {
    WppError,
    WppUnavailableError,
    WppVersionMismatchError,
    WppBridgeError,
    WppSerializationError,
    redactIdentifiers,
} = require('../../src/core/WppErrors');

describe('core WppErrors', function () {
    describe('redactIdentifiers', function () {
        it('replaces user, group, lid and broadcast JIDs', function () {
            const text = redactIdentifiers(
                'failed for 5511999999999@c.us, 12345-67890@g.us, ' +
                    '123456789012345@lid and status@broadcast',
            );

            expect(text).to.equal(
                'failed for [redacted-id], [redacted-id], ' +
                    '[redacted-id] and [redacted-id]',
            );
        });

        it('replaces bare phone-number-like tokens', function () {
            const text = redactIdentifiers(
                'send to 5511999999999 or +5511999999999 failed',
            );

            expect(text).to.not.match(/\d{10,15}/);
            expect(text).to.contain('[redacted-number]');
        });

        it('keeps version strings and short numbers intact', function () {
            const text =
                'WhatsApp Web 2.3000.1017054665 timed out after 30000 ms';

            expect(redactIdentifiers(text)).to.equal(text);
        });

        it('handles non-string input without throwing', function () {
            expect(redactIdentifiers(null)).to.equal('');
            expect(redactIdentifiers(undefined)).to.equal('');
            expect(redactIdentifiers(1234567890123)).to.equal(
                '[redacted-number]',
            );
        });
    });

    describe('error classes', function () {
        it('creates a sanitized WppError with a default code', function () {
            const error = new WppError('failed for 5511999999999@c.us');

            expect(error).to.be.instanceOf(Error);
            expect(error).to.be.instanceOf(WppError);
            expect(error.name).to.equal('WppError');
            expect(error.code).to.equal('WPP_ERROR');
            expect(error.message).to.equal('failed for [redacted-id]');
        });

        it('preserves a custom code and cause', function () {
            const cause = new Error('inner');
            const error = new WppError('boom', {
                code: 'CUSTOM_CODE',
                cause,
            });

            expect(error.code).to.equal('CUSTOM_CODE');
            expect(error.cause).to.equal(cause);
        });

        it('sets default codes and names on every subclass', function () {
            const cases = [
                [
                    new WppUnavailableError(),
                    'WppUnavailableError',
                    'WPP_UNAVAILABLE',
                ],
                [
                    new WppVersionMismatchError(),
                    'WppVersionMismatchError',
                    'WPP_VERSION_MISMATCH',
                ],
                [new WppBridgeError(), 'WppBridgeError', 'WPP_BRIDGE'],
                [
                    new WppSerializationError(),
                    'WppSerializationError',
                    'WPP_SERIALIZATION',
                ],
            ];

            for (const [error, name, code] of cases) {
                expect(error).to.be.instanceOf(WppError);
                expect(error.name).to.equal(name);
                expect(error.code).to.equal(code);
                expect(error.message).to.be.a('string').and.not.be.empty;
            }
        });

        it('stores version gate details and redacts subclass messages', function () {
            const error = new WppVersionMismatchError(
                'version mismatch for 5511999999999@c.us',
                {
                    supportedRange: '>= 2.3000.1038792969-alpha',
                    detectedVersion: '2.3000.1017054665',
                },
            );

            expect(error.message).to.equal(
                'version mismatch for [redacted-id]',
            );
            expect(error.supportedRange).to.equal('>= 2.3000.1038792969-alpha');
            expect(error.detectedVersion).to.equal('2.3000.1017054665');
        });

        it('defaults version gate details to null', function () {
            const error = new WppVersionMismatchError();

            expect(error.supportedRange).to.equal(null);
            expect(error.detectedVersion).to.equal(null);
        });
    });
});
