const { spawn } = require('child_process');

console.log('Testing gemini one-shot...');

const cmd = process.platform === 'win32' ? 'cmd.exe' : 'bash';
const args = process.platform === 'win32' ? ['/c', 'gemini', 'hello'] : ['-c', 'gemini hello'];

const child = spawn(cmd, args, {
    cwd: process.cwd(),
    env: { ...process.env, FORCE_COLOR: '1' }
});

child.stdout.on('data', (d) => console.log('STDOUT:', d.toString()));
child.stderr.on('data', (d) => console.log('STDERR:', d.toString()));
child.on('exit', (c) => console.log('EXIT:', c));
