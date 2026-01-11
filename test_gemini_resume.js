const { spawn } = require('child_process');

console.log('Testing gemini continuation...');

const cmd = process.platform === 'win32' ? 'cmd.exe' : 'bash';
const args = process.platform === 'win32' 
    ? ['/c', 'gemini', '--resume', 'latest', 'tell me a joke'] 
    : ['-c', 'gemini --resume latest "tell me a joke"'];

const child = spawn(cmd, args, {
    cwd: process.cwd(),
    env: { ...process.env, FORCE_COLOR: '1' }
});

child.stdout.on('data', (d) => console.log('STDOUT:', d.toString()));
child.stderr.on('data', (d) => console.log('STDERR:', d.toString()));
child.on('exit', (c) => console.log('EXIT:', c));
