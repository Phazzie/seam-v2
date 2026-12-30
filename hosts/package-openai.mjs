// Build a separate marketplace. The source tree has a Claude manifest and different hooks.
import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const repo = realpathSync.native(resolve(import.meta.dirname, '..'));
const templates = 'hosts/openai/';
const manifest = JSON.parse(readFileSync(join(repo, templates, 'plugin.json'), 'utf8'));
const { name, version, description, author, extensions } = manifest;
const catalog = {
  name: 'seam-local',
  interface: { displayName: 'Seam Local' },
  plugins: [{
    name,
    source: { source: 'local', path: './plugins/' + name },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
    category: 'Developer Tools',
  }],
};

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

function releaseFiles() {
  const files = execFileSync('git', ['ls-files', '-z', '--', 'dist', 'bin'], { cwd: repo, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  const required = ['bin/seam', 'bin/seam.cmd', 'dist/seam.mjs', 'dist/hook.mjs', 'dist/hook-worker.mjs'];
  for (const file of required) {
    if (!files.includes(file)) throw new Error('Missing required release file ' + file);
  }
  for (const file of files) {
    if (!required.includes(file) && !/^dist\/chunks\/[\w-]+\.mjs$/.test(file)) {
      throw new Error('Unexpected release file ' + file);
    }
  }
  return files;
}

function copyAsset(file, plugin) {
  const source = join(repo, file);
  if (!lstatSync(source).isFile() || realpathSync.native(source) !== source) throw new Error('Expected a regular file at ' + file);
  const target = join(plugin, file.startsWith(templates) ? file.slice(templates.length) : file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}

function packagePlugin(output) {
  if (name !== 'seam-v2') throw new Error('Expected the seam-v2 manifest');
  const files = releaseFiles();
  mkdirSync(dirname(output), { recursive: true });
  try {
    mkdirSync(output);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Output already exists. Choose a new marketplace directory.');
    throw error;
  }
  try {
    const codex = join(output, 'plugins', name);
    const portable = join(output, 'portable', name);
    for (const plugin of [codex, portable]) {
      copyAsset(templates + 'skills/seam-v2/SKILL.md', plugin);
      copyAsset('docs/OPENAI.md', plugin);
      copyAsset('docs/SERVICES.md', plugin);
      copyAsset('docs/REBUILD.md', plugin);
      copyAsset('docs/GUIDED.md', plugin);
      copyAsset('docs/VERIFICATION.md', plugin);
      for (const doc of ['CONTRACT', 'UI-FAILURE-STATES', 'MIGRATION', 'CUTOVER']) copyAsset('docs/templates/' + doc + '.md', plugin);
    }
    // A portable root manifest suppresses hook discovery in some Codex releases.
    copyAsset(templates + 'plugin.json', portable);
    // The portable workspace runs the same CLI. Never install or register desktop hooks here.
    const scripts = join(portable, 'skills', 'seam-v2', 'scripts');
    for (const file of files) {
      if (file === 'dist/seam.mjs' || file.startsWith('dist/chunks/')) copyAsset(file, scripts);
    }
    for (const file of files) copyAsset(file, codex);
    copyAsset(templates + 'hooks/hooks.json', codex);
    writeJson(join(codex, '.codex-plugin/plugin.json'), {
      name, version, author, skills: './skills/', hooks: './hooks/hooks.json',
      description: description + ' Check local Codex shell and patch calls in Seam projects.',
      ...extensions['com.openai'],
    });
    writeJson(join(output, '.agents/plugins/marketplace.json'), catalog);
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}

try {
  if (process.argv.length !== 3 || !process.argv[2].trim()) throw new Error('Usage: node hosts/package-openai.mjs <new-directory>');
  const destination = resolve(process.argv[2]);
  packagePlugin(destination);
  console.log('Created local marketplace at ' + destination);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
