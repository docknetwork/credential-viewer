import { credentialStore, verifier } from '../../src/adapters.js';
import { getConfig } from '../../src/config.js';
import { createHandler } from '../../src/handler.js';

export default createHandler({ store: credentialStore, verifier, config: getConfig() });
