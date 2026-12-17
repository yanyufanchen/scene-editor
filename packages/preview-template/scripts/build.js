const { cpSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const outDir = join(root, 'dist');

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'index.html'), join(outDir, 'index.html'));
cpSync(join(root, 'main.js'), join(outDir, 'main.js'));

console.log('预览模板已构建到 dist');