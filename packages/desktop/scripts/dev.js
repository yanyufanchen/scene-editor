const { spawn } = require('node:child_process');
const electron = require('electron');

const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    SCENE_EDITOR_DEV_URL: process.env.SCENE_EDITOR_DEV_URL ?? 'http://127.0.0.1:5173',
  },
});

child.on('exit', (code) => process.exit(code ?? 0));