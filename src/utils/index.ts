import { t } from '../l10n';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

export async function findFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.unref();
        server.on('error', reject);
        server.listen(0, () => {
            const port = (server.address() as net.AddressInfo).port;
            server.close(() => resolve(port));
        });
    });
}

export async function findFreePorts(count: number): Promise<number[]> {
    const servers: net.Server[] = [];
    const ports: number[] = [];
    for (let i = 0; i < count; i++) {
        await new Promise<void>((resolve, reject) => {
            const server = net.createServer();
            server.unref();
            server.on('error', reject);
            server.listen(0, () => {
                ports.push((server.address() as net.AddressInfo).port);
                servers.push(server);
                resolve();
            });
        });
    }
    await Promise.all(servers.map(s => new Promise<void>(r => s.close(() => r()))));
    return ports;
}

export async function findFreeVncDisplay(): Promise<{ display: number, port: number }> {
    for (let display = 1; display < 100; display++) {
        const port = 5900 + display;
        try {
            await new Promise<void>((resolve, reject) => {
                const server = net.createServer();
                server.once('error', reject);
                server.listen(port, () => {
                    server.close(() => resolve());
                });
            });
            return { display, port };
        } catch (err) {}
    }
    throw new Error(t('emulator.error.noVncDisplay'));
}

export function isVersionAtLeast(versionStr: string, minimum: string): boolean {
    const parse = (v: string) => v.split('-')[0].split('.').map(Number);
    const a = parse(versionStr);
    const b = parse(minimum);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const av = a[i] ?? 0;
        const bv = b[i] ?? 0;
        if (av !== bv) { return av > bv; }
    }
    return true;
}

export function getSdkPersistDir(): string {
    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Application Support', 'Pebble SDK');
    }
    return path.join(os.homedir(), '.pebble-sdk');
}

export async function getSdkVersion(): Promise<string> {
    try {
        const currentPath = path.join(getSdkPersistDir(), 'SDKs', 'current');
        if (fs.existsSync(currentPath)) {
            const realPath = fs.realpathSync(currentPath);
            return path.basename(realPath);
        }
    } catch (err) {}
    return 'current';
}

export async function getPythonPath(): Promise<string> {
    try {
        const pebblePath = await new Promise<string>((resolve, reject) => {
            cp.exec('which pebble', (err, stdout) => {
                if (err) reject(err);
                else resolve(stdout.trim());
            });
        });

        if (pebblePath) {
            const firstLine = fs.readFileSync(pebblePath, 'utf8').split('\n')[0];
            if (firstLine.startsWith('#!')) {
                const pythonPath = firstLine.slice(2).trim();
                if (fs.existsSync(pythonPath)) return pythonPath;
            }
        }
    } catch (err) {}
    return 'python3';
}

export function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return false;
    }
}

export async function waitForPort(port: number, process: cp.ChildProcess | number, timeout = 15000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (typeof process !== 'number' && process.exitCode !== null) {
            throw new Error(t('emulator.error.processExited', process.exitCode, port));
        }
        try {
            await new Promise<void>((resolve, reject) => {
                const socket = net.createConnection(port, 'localhost');
                socket.setTimeout(1000);
                socket.on('connect', () => {
                    socket.destroy();
                    resolve();
                });
                socket.on('error', reject);
                socket.on('timeout', () => {
                    socket.destroy();
                    reject(new Error('Socket timeout'));
                });
            });
            return;
        } catch (err) {
            await new Promise(r => setTimeout(r, 500));
        }
    }
    throw new Error(t('emulator.error.portTimeout', port));
}

export async function waitForVncReady(port: number, proc: cp.ChildProcess | number, timeout = 15000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (typeof proc !== 'number' && (proc as cp.ChildProcess).exitCode !== null) {
            throw new Error(t('emulator.error.processExitedVnc', port));
        }
        try {
            await new Promise<void>((resolve, reject) => {
                const socket = net.createConnection(port, 'localhost');
                let received = '';
                socket.setTimeout(2000);
                socket.on('data', chunk => {
                    received += chunk.toString('ascii');
                    if (received.startsWith('RFB ')) {
                        socket.end();
                        resolve();
                    }
                });
                socket.on('error', reject);
                socket.on('timeout', () => { socket.destroy(); reject(new Error('timeout')); });
            });
            return;
        } catch {
            await new Promise(r => setTimeout(r, 500));
        }
    }
    throw new Error(t('emulator.error.vncNotReady', port));
}
