// Print a settings fragment. Never overwrite a host's existing hooks or project settings.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const templates = new Map([
  ['codex', 'codex/hooks.json'],
  ['cursor', 'cursor/hooks.json'],
  ['gemini', 'gemini/settings.json'],
  ['grok', 'grok/seam.json'],
]);

const template = templates.get(process.argv[2]);
if (!template || process.argv.length !== 3) {
  console.error('Usage: node hosts/render.mjs <codex|cursor|gemini|grok>');
  process.exit(1);
}
const root = resolve(import.meta.dirname, '..');
if (!existsSync(join(root, 'dist/hook.mjs')) || !existsSync(join(root, 'dist/hook-worker.mjs'))) {
  console.error('The guard bundle is missing. Run npm run build in the plugin folder first.');
  process.exit(1);
}

// These hosts run commands through a shell. Quote spaces and refuse paths that
// the shell could expand even inside double quotes. Use forward slashes on Windows.
const settings = JSON.parse(readFileSync(join(import.meta.dirname, template), 'utf8'), (key, value) => {
  if (key !== 'command') return value;
  if (!['node cursor-plugin/hooks/run.mjs', 'node gemini-plugin/run.mjs'].includes(value)) {
    throw new Error('Unrecognized hook command in ' + template);
  }
  const runner = join(root, value.slice('node '.length));
  if (!existsSync(runner)) throw new Error('The plugin is missing ' + value.slice('node '.length));
  const path = runner.split(sep).join('/');
  if (/["$%!`\\\x00-\x1f]/.test(path)) {
    throw new Error('Move the plugin to a path without shell expansion characters and try again.');
  }
  return 'node "' + path + '"';
});
console.log(JSON.stringify(settings, null, 2));
