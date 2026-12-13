import { kv, tasks } from 'sdk';

const probeLifetime = 60 * 60;

export default async function (input) {
  const { action, probeId, fail = false } = input;
  if (typeof probeId !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(probeId)) {
    throw new Error('Provide a short phase-zero probeId');
  }
  const key = `phase-zero:queue:${probeId}`;

  if (action === 'enqueue') {
    await tasks.enqueue('queueProbe', { action: 'execute', probeId, fail }, { delay: 5 });
    console.info('Phase-zero queue probe accepted');
    return;
  }
  if (action === 'inspect') {
    console.info(JSON.stringify({
      attempts: (await kv.get(`${key}:attempts`, { consistent: true })) ?? 0,
      completed: (await kv.get(`${key}:completed`, { consistent: true })) === true,
    }));
    return;
  }
  if (action !== 'execute') {
    throw new Error('Unknown phase-zero queue probe action');
  }

  await kv.incr(`${key}:attempts`, 1, { ttl: probeLifetime });
  if (fail) throw new Error('Intentional phase-zero task failure');
  await kv.set(`${key}:completed`, true, { ttl: probeLifetime });
}
