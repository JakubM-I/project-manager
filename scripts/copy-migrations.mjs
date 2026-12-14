import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Ships the versioned SQL migrations next to the built server so `npm start`
// runs the same schema files that `src/` reads during development.
const projectRoot = resolve(import.meta.dirname, '..');
const source = resolve(projectRoot, 'migrations');
const destination = resolve(projectRoot, 'dist', 'migrations');

rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
cpSync(source, destination, { recursive: true });

console.info(`[project-manager] copied migrations to ${destination}`);
