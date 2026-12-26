const { expect } = require('chai');

const {
    ActionQueue,
    ActionQueueError,
    ActionQueueTimeoutError,
    ActionQueueResetError,
} = require('../../src/core/ActionQueue');

async function capture(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('Expected promise to reject');
}

describe('core ActionQueue', function () {
    it('runs tasks serially in FIFO order and reports counts', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 1000 });
        const order = [];
        let releaseFirst;
        const first = queue.run(
            () =>
                new Promise((resolve) => {
                    order.push('start-1');
                    releaseFirst = () => {
                        order.push('end-1');
                        resolve('one');
                    };
                }),
            { timeoutMs: 0 },
        );
        const second = queue.run(
            async () => {
                order.push('start-2');
                return 'two';
            },
            { timeoutMs: 0 },
        );

        expect(queue.activeCount).to.equal(1);
        expect(queue.pendingCount).to.equal(1);
        expect(order).to.deep.equal(['start-1']);

        releaseFirst();
        expect(await Promise.all([first, second])).to.deep.equal([
            'one',
            'two',
        ]);
        expect(order).to.deep.equal(['start-1', 'end-1', 'start-2']);
        expect(queue.activeCount).to.equal(0);
        expect(queue.pendingCount).to.equal(0);
        await queue.idle();
    });

    it('lets a high-priority task run before queued normal tasks', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 0 });
        const order = [];
        let releaseGate;
        const gate = queue.run(
            () =>
                new Promise((resolve) => {
                    order.push('gate-start');
                    releaseGate = () => {
                        order.push('gate-end');
                        resolve('gate');
                    };
                }),
        );
        const normalA = queue.run(() => {
            order.push('normal-a');
            return 'a';
        });
        const normalB = queue.run(() => {
            order.push('normal-b');
            return 'b';
        });
        const high = queue.run(
            () => {
                order.push('high');
                return 'high';
            },
            { priority: 'high' },
        );
        const highB = queue.run(
            () => {
                order.push('high-b');
                return 'high-b';
            },
            { priority: 'high' },
        );

        expect(queue.pendingCount).to.equal(4);
        releaseGate();
        expect(
            await Promise.all([gate, normalA, normalB, high, highB]),
        ).to.deep.equal(['gate', 'a', 'b', 'high', 'high-b']);
        expect(order).to.deep.equal([
            'gate-start',
            'gate-end',
            'high',
            'high-b',
            'normal-a',
            'normal-b',
        ]);
    });

    it('rejects a non-function task with TypeError', async function () {
        const queue = new ActionQueue();

        const error = await capture(queue.run('not-a-function'));

        expect(error).to.be.instanceOf(TypeError);
        expect(error.message).to.contain('expects a function');
        expect(queue.activeCount).to.equal(0);
        expect(queue.pendingCount).to.equal(0);
    });

    it('rejects with the task error and continues with the next task', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 0 });
        const thrown = queue.run(() => {
            throw new Error('sync boom');
        });
        const asyncRejected = queue.run(async () => {
            throw new Error('async boom');
        });
        const next = queue.run(() => 'next');

        expect((await capture(thrown)).message).to.equal('sync boom');
        expect((await capture(asyncRejected)).message).to.equal('async boom');
        expect(await next).to.equal('next');
        await queue.idle();
    });

    it('times out slow tasks, releases the lane and ignores late settlement', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 1000 });
        let lateResolve;
        let lateReject;
        let unhandled = null;
        const onUnhandled = (reason) => {
            unhandled = reason;
        };
        process.on('unhandledRejection', onUnhandled);
        try {
            const slowResolve = queue.run(
                () => new Promise((resolve) => (lateResolve = resolve)),
                { timeoutMs: 15 },
            );
            const slowReject = queue.run(
                () =>
                    new Promise((resolve, reject) => {
                        lateReject = reject;
                    }),
                { timeoutMs: 15 },
            );
            const after = queue.run(() => 'after', { timeoutMs: 500 });

            const firstError = await capture(slowResolve);
            expect(firstError).to.be.instanceOf(ActionQueueTimeoutError);
            expect(firstError).to.be.instanceOf(ActionQueueError);
            expect(firstError.code).to.equal('ACTION_QUEUE_TIMEOUT');
            expect(firstError.timeoutMs).to.equal(15);

            const secondError = await capture(slowReject);
            expect(secondError).to.be.instanceOf(ActionQueueTimeoutError);

            expect(await after).to.equal('after');
            expect(queue.activeCount).to.equal(0);
            expect(queue.pendingCount).to.equal(0);

            lateResolve('too late');
            lateReject(new Error('late rejection'));
            await new Promise((resolve) => setImmediate(resolve));
            expect(unhandled).to.equal(null);
            expect(await queue.run(() => 'still-working')).to.equal(
                'still-working',
            );
        } finally {
            process.removeListener('unhandledRejection', onUnhandled);
        }
    });

    it('reset invalidates active and queued work and bumps the epoch', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 0 });
        let releaseOld;
        let releaseNew;
        const active = queue.run(
            () =>
                new Promise((resolve) => {
                    releaseOld = resolve;
                }),
            { timeoutMs: 0 },
        );
        const highQueued = queue.run(() => 'never-high', {
            priority: 'high',
        });
        const normalQueued = queue.run(() => 'never-normal');
        expect(queue.activeCount).to.equal(1);
        expect(queue.pendingCount).to.equal(2);

        const epochBefore = queue.epoch;
        queue.reset();

        expect(queue.epoch).to.equal(epochBefore + 1);
        expect(queue.activeCount).to.equal(0);
        expect(queue.pendingCount).to.equal(0);
        for (const promise of [active, highQueued, normalQueued]) {
            const error = await capture(promise);
            expect(error).to.be.instanceOf(ActionQueueResetError);
            expect(error.code).to.equal('ACTION_QUEUE_RESET');
        }
        await queue.idle();

        const newActive = queue.run(
            () =>
                new Promise((resolve) => {
                    releaseNew = resolve;
                }),
            { timeoutMs: 0 },
        );
        const newQueued = queue.run(() => 'after-reset', { timeoutMs: 0 });
        expect(queue.activeCount).to.equal(1);
        expect(queue.pendingCount).to.equal(1);

        releaseOld('abandoned');
        await new Promise((resolve) => setImmediate(resolve));
        expect(queue.activeCount).to.equal(1);

        releaseNew('fresh');
        expect(await newActive).to.equal('fresh');
        expect(await newQueued).to.equal('after-reset');
        await queue.idle();
    });

    it('idle waits until active and queued tasks finish', async function () {
        const queue = new ActionQueue({ defaultTimeoutMs: 0 });
        let release;
        const first = queue.run(
            () =>
                new Promise((resolve) => {
                    release = resolve;
                }),
            { timeoutMs: 0 },
        );
        let idleResolved = false;
        const idlePromise = queue.idle().then(() => {
            idleResolved = true;
        });
        await Promise.resolve();

        expect(idleResolved).to.equal(false);
        release('done');
        await first;
        await idlePromise;
        expect(idleResolved).to.equal(true);
    });
});
