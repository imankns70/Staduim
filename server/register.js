import { registerHooks } from 'node:module';

const telegramModules = new URL('../tgcloud/', import.meta.url).href;
const hostedSdk = new URL('./sdk.js', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk' && context.parentURL?.startsWith(telegramModules)) {
      return { url: hostedSdk, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
