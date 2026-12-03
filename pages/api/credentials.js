import { getConfig } from '../../src/config.js';
import { createStoreHandler } from '../../src/store-handler.js';
import { createSourceFromConfig } from '../../src/stores/credential-store.js';

const appConfig = getConfig();

export default createStoreHandler({ source: createSourceFromConfig(appConfig), config: appConfig });

// Next.js route settings. Credentials are small; reject anything larger before parsing it.
export const config = { api: { bodyParser: { sizeLimit: '256kb' } } };
