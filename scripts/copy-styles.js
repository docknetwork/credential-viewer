// Copies prettyvc's built-in template stylesheets into public/styles (generated, git-ignored).
import { copyFileSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const source = path.dirname(require.resolve('@docknetwork/prettyvc/package.json'));
const target = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'styles');

['card', 'diploma', 'hackathon'].forEach((name) => {
  copyFileSync(path.join(source, 'styles', `${name}.css`), path.join(target, `${name}.css`));
});
