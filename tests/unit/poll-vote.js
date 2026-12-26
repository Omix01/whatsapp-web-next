const { expect } = require('chai');

const PollVote = require('../../src/structures/PollVote');

function parentMessage(pollOptions) {
    return {
        id: {
            id: 'ABC',
            remote: '123@c.us',
            fromMe: false,
        },
        type: 'poll_creation',
        pollOptions,
    };
}

describe('PollVote', function () {
    it('marks selected options whose localId is missing as unnamed', function () {
        const vote = new PollVote(null, {
            sender: '123@c.us',
            selectedOptionLocalIds: [1, 9],
            senderTimestampMs: 1,
            parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
            parentMessage: parentMessage([
                { name: 'Yes', localId: 0 },
                { name: 'No', localId: 1 },
            ]),
        });

        expect(vote.selectedOptions).to.deep.equal([
            { name: 'No', localId: 1 },
            { name: undefined, localId: 9 },
        ]);
    });

    it('handles a missing poll option list and missing selections', function () {
        const withoutOptions = new PollVote(null, {
            sender: '123@c.us',
            selectedOptionLocalIds: [0],
            senderTimestampMs: 1,
            parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
            parentMessage: parentMessage(undefined),
        });
        expect(withoutOptions.selectedOptions).to.deep.equal([
            { name: undefined, localId: 0 },
        ]);

        const withoutIds = new PollVote(null, {
            sender: '123@c.us',
            senderTimestampMs: 1,
            parentMsgKey: { _serialized: 'false_123@c.us_ABC' },
        });
        expect(withoutIds.selectedOptions).to.deep.equal([]);
    });
});
