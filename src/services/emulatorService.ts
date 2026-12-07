import * as vscode from 'vscode';
import { EventEmitter } from 'events';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as os from 'os';
import * as net from 'net';
import { 
    EmulatorInfo, EmulatorState, IEmulatorService, Platform, 
    InternalEmulatorState, PebbleEmulatorStateFile, QemuPorts, QemuProtocol
} from '../types';
import { APP_LOG_ENDPOINT, PypkjsClient, parseAppLog } from './pypkjsClient';
import { findFreePorts, findFreeVncDisplay, getSdkPersistDir, getSdkVersion, getPythonPath, isProcessAlive, isVersionAtLeast, waitForPort, waitForVncReady } from '../utils';
import { detectQemuVersion, QemuCli } from './qemuCli';
import { t } from '../l10n';

interface ManagedEmulator {
    qemu: cp.ChildProcess | number;
    pypkjs: cp.ChildProcess | number;
    websockify: cp.ChildProcess | number;
    phone: PypkjsClient;
    info: EmulatorInfo;
    qemuPorts: QemuPorts;
    pypkjsPort: number;
    websockifyPort: number;
    version: string;
    unwatch?: () => void;
}

export class EmulatorService extends EventEmitter implements IEmulatorService {
    private _emulators = new Map<Platform, ManagedEmulator>();
    private _outputChannel: vscode.OutputChannel;
    private _internalStateFile: string;
    private _qemuDataDir: string;

    constructor(context: vscode.ExtensionContext) {
        super();
        this._qemuDataDir = context.asAbsolutePath(path.join('resources', 'qemu'));
        this._outputChannel = vscode.window.createOutputChannel('Rebble Emulator');
        this._internalStateFile = path.join(context.globalStorageUri.fsPath, 'emulator-state.json');
        
        if (!fs.existsSync(context.globalStorageUri.fsPath)) {
            fs.mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
        }

        this._loadInternalState();
    }

    private _log(message: string): void {
        this._outputChannel.appendLine(`[${new Date().toLocaleTimeString()}] ${message}`);
    }

    async start(platform: Platform): Promise<void> {
        this._emitState(platform, 'starting');
        this._outputChannel.show(true);
        this._log(`Starting ${platform} emulator...`);

        try {
            const persistDir = getSdkPersistDir();
            const sdkDir = path.join(persistDir, 'SDKs', 'current', 'sdk-core');
            const toolchainDir = path.join(persistDir, 'SDKs', 'current', 'toolchain');

            if (!fs.existsSync(sdkDir)) {
                throw new Error(t('emulator.error.sdkNotFound', sdkDir));
            }

            const pythonBin = await getPythonPath();
            let qemuBin = process.env.PEBBLE_QEMU_PATH || 'qemu-pebble';
            const whichResult = cp.spawnSync('which', [qemuBin], { stdio: 'ignore' });
            if (whichResult.status !== 0) {
                const toolchainQemu = path.join(toolchainDir, 'bin', 'qemu-pebble');
                if (fs.existsSync(toolchainQemu)) qemuBin = toolchainQemu;
            }

            const microFlash = path.join(sdkDir, 'pebble', platform, 'qemu', 'qemu_micro_flash.bin');
            const spiFlashSrc = path.join(sdkDir, 'pebble', platform, 'qemu', 'qemu_spi_flash.bin.bz2');
            const version = await getSdkVersion();
            const platformPersistDir = path.join(persistDir, version, platform);
            const spiFlash = path.join(platformPersistDir, 'qemu_spi_flash.bin');

            if (!fs.existsSync(microFlash)) throw new Error(t('emulator.error.microFlashNotFound', microFlash));

            if (!fs.existsSync(spiFlash)) {
                this._log(`Preparing SPI flash at ${spiFlash}...`);
                await fsPromises.mkdir(platformPersistDir, { recursive: true });
                if (fs.existsSync(spiFlashSrc)) {
                    const bunzip2 = cp.spawnSync('bunzip2', ['-c', spiFlashSrc], {
                        encoding: 'buffer',
                        maxBuffer: 64 * 1024 * 1024,
                    });
                    if (bunzip2.status === 0 && bunzip2.stdout?.length) {
                        await fsPromises.writeFile(spiFlash, bunzip2.stdout);
                    } else {
                        const spiFlashBinSrc = path.join(sdkDir, 'pebble', platform, 'qemu', 'qemu_spi_flash.bin');
                        if (fs.existsSync(spiFlashBinSrc)) await fsPromises.copyFile(spiFlashBinSrc, spiFlash);
                    }
                } else {
                    const spiFlashBinSrc = path.join(sdkDir, 'pebble', platform, 'qemu', 'qemu_spi_flash.bin');
                    if (fs.existsSync(spiFlashBinSrc)) await fsPromises.copyFile(spiFlashBinSrc, spiFlash);
                }
            }

            const [qemuPort, serialPort, gdbPort, monitorPort, websockifyPort, pypkjsPort] = await findFreePorts(6);
            const { display: vncDisplay, port: vncTcpPort } = await findFreeVncDisplay();

            this._log(`Ports: QEMU=${qemuPort}, Serial=${serialPort}, VNC=:${vncDisplay}, Websockify=${websockifyPort}, pypkjs=${pypkjsPort}`);

            const env = { ...process.env };
            if (process.platform === 'darwin') {
                const toolchainLibPath = path.join(toolchainDir, 'lib');
                env.DYLD_LIBRARY_PATH = toolchainLibPath + (env.DYLD_LIBRARY_PATH ? ':' + env.DYLD_LIBRARY_PATH : '');
            }

            const qemuVersionInfo = await detectQemuVersion(qemuBin, env);
            const qemuCli = new QemuCli(qemuVersionInfo);
            this._log(`qemu-pebble version: ${qemuVersionInfo.raw ?? 'unknown'} (using ${qemuCli.usesNewCli ? 'new' : 'legacy'} CLI syntax)`);

            const qemuArgs = [
                '-rtc', 'base=localtime', '-serial', 'null',
                '-serial', qemuCli.tcpServerChardev(qemuPort),
                '-serial', qemuCli.tcpServerChardev(serialPort),
                ...qemuCli.firmwareArgs(microFlash),
                '-gdb', qemuCli.tcpServerChardev(gdbPort),
                '-monitor', qemuCli.tcpServerChardev(monitorPort),
                '-display', 'none', '-vnc', `:${vncDisplay}`,
                '-L', path.join(toolchainDir, 'lib', 'pc-bios'),
                '-L', this._qemuDataDir
            ];

            qemuArgs.push(...qemuCli.platformArgs(platform, spiFlash, version));

            this._log(`Spawning QEMU: ${qemuBin} ${qemuArgs.join(' ')}`);
            const qemuProc = cp.spawn(qemuBin, qemuArgs, { env });
            qemuProc.stdout?.on('data', (d) => this._log(`[QEMU STDOUT] ${d.toString().trim()}`));
            qemuProc.stderr?.on('data', (d) => this._log(`[QEMU STDERR] ${d.toString().trim()}`));
            
            await waitForPort(qemuPort, qemuProc);
            await waitForPort(serialPort, qemuProc);
            await this._waitForBoot(serialPort);

            this._log(`Spawning pypkjs...`);
            const pypkjsArgs = [
                '-m', 'pypkjs', '--qemu', `localhost:${qemuPort}`,
                '--port', pypkjsPort.toString(), '--persist', platformPersistDir,
            ];
            const pypkjsProc = cp.spawn(pythonBin, pypkjsArgs);
            pypkjsProc.stdout?.on('data', (d) => this._log(`[pypkjs STDOUT] ${d.toString().trim()}`));
            pypkjsProc.stderr?.on('data', (d) => this._log(`[pypkjs STDERR] ${d.toString().trim()}`));

            await waitForPort(pypkjsPort, pypkjsProc, 30000);

            await waitForVncReady(vncTcpPort, qemuProc);

            this._log(`Spawning websockify...`);
            const websockifyArgs = [
                '-m', 'websockify', '--heartbeat=30',
                websockifyPort.toString(), `localhost:${vncTcpPort}`
            ];
            const websockifyProc = cp.spawn(pythonBin, websockifyArgs);
            websockifyProc.stdout?.on('data', (d) => this._log(`[websockify STDOUT] ${d.toString().trim()}`));
            websockifyProc.stderr?.on('data', (d) => this._log(`[websockify STDERR] ${d.toString().trim()}`));

            await waitForPort(websockifyPort, websockifyProc, 15000);

            const info: EmulatorInfo = { platform, state: 'running', pid: qemuProc.pid, vncWsPort: websockifyPort, gdbPort };
            const qemuPorts: QemuPorts = { qemu: qemuPort, serial: serialPort, gdb: gdbPort, monitor: monitorPort, vncDisplay, vncTcp: vncTcpPort };
            const managed: ManagedEmulator = {
                qemu: qemuProc, pypkjs: pypkjsProc, websockify: websockifyProc, phone: new PypkjsClient(pypkjsPort), info,
                qemuPorts, pypkjsPort, websockifyPort, version
            };

            this._emulators.set(platform, managed);
            this._watchQemu(platform, managed);
            await this._updatePebbleStateFile(platform, managed);
            this._saveInternalState();

            this.emit('stateChange', info);
            this._log(`${platform} emulator started successfully.`);

        } catch (err: any) {
            this._log(`Failed to start emulator: ${err.message}`);
            this._emitState(platform, 'stopped');
            throw err;
        }
    }

    private async _updatePebbleStateFile(platform: Platform, managed: ManagedEmulator | null): Promise<void> {
        const stateFile = path.join(os.tmpdir(), 'pb-emulator.json');
        let state: PebbleEmulatorStateFile = {};
        try {
            if (fs.existsSync(stateFile)) state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        } catch (err: any) { this._log(`Failed to read pebble state file: ${err.message}`); }

        if (managed) {
            const qemuPid = typeof managed.qemu === 'number' ? managed.qemu : managed.qemu.pid!;
            const pypkjsPid = typeof managed.pypkjs === 'number' ? managed.pypkjs : managed.pypkjs.pid!;
            const websockifyPid = typeof managed.websockify === 'number' ? managed.websockify : managed.websockify.pid!;

            if (!state[platform]) state[platform] = {};
            state[platform][managed.version] = {
                qemu: {
                    pid: qemuPid, port: managed.qemuPorts.qemu, serial: managed.qemuPorts.serial,
                    gdb: managed.qemuPorts.gdb, monitor: managed.qemuPorts.monitor,
                    vnc: true, vnc_display: managed.qemuPorts.vncDisplay, vnc_tcp_port: managed.qemuPorts.vncTcp
                },
                pypkjs: { pid: pypkjsPid, port: managed.pypkjsPort },
                websockify: { pid: websockifyPid, port: managed.websockifyPort },
                version: managed.version
            };
        } else if (state[platform]) {
            delete state[platform];
        }

        try {
            fs.writeFileSync(stateFile, JSON.stringify(state, null, 4));
        } catch (err: any) { this._log(`Failed to write pebble state file: ${err.message}`); }
    }

    private _saveInternalState(): void {
        const state: InternalEmulatorState = {};
        for (const [platform, managed] of this._emulators.entries()) {
            state[platform] = {
                qemuPid: typeof managed.qemu === 'number' ? managed.qemu : managed.qemu.pid!,
                pypkjsPid: typeof managed.pypkjs === 'number' ? managed.pypkjs : managed.pypkjs.pid!,
                websockifyPid: typeof managed.websockify === 'number' ? managed.websockify : managed.websockify.pid!,
                qemuPorts: managed.qemuPorts, pypkjsPort: managed.pypkjsPort, websockifyPort: managed.websockifyPort,
                version: managed.version, info: managed.info
            };
        }
        try {
            fs.writeFileSync(this._internalStateFile, JSON.stringify(state, null, 4));
        } catch (err: any) { this._log(`Failed to save internal state: ${err.message}`); }
    }

    private _loadInternalState(): void {
        if (!fs.existsSync(this._internalStateFile)) return;
        try {
            const state: InternalEmulatorState = JSON.parse(fs.readFileSync(this._internalStateFile, 'utf8'));
            for (const [platform, s] of Object.entries(state)) {
                if (isProcessAlive(s.qemuPid)) {
                    if ('proxyPort' in s) {
                        for (const pid of [s.qemuPid, s.pypkjsPid, s.websockifyPid]) { try { process.kill(pid, 'SIGKILL'); } catch {} }
                        void this._updatePebbleStateFile(platform as Platform, null);
                        this._log(`Stopped ${platform} emulator left by an older version of the extension.`);
                        continue;
                    }
                    const managed: ManagedEmulator = {
                        qemu: s.qemuPid, pypkjs: s.pypkjsPid, websockify: s.websockifyPid, phone: new PypkjsClient(s.pypkjsPort),
                        qemuPorts: s.qemuPorts, pypkjsPort: s.pypkjsPort, websockifyPort: s.websockifyPort,
                        version: s.version, info: s.info
                    };
                    this._emulators.set(platform as Platform, managed);
                    this._watchQemu(platform as Platform, managed);
                    this._log(`Re-attached to ${platform} emulator.`);
                }
            }
        } catch (err: any) { this._log(`Failed to load internal state: ${err.message}`); }
    }

    private _watchQemu(platform: Platform, managed: ManagedEmulator): void {
        const onExit = () => {
            if (this._emulators.get(platform) !== managed) { return; }
            this._log(`${platform} emulator exited unexpectedly.`);
            void this.stop(platform);
        };
        if (typeof managed.qemu === 'number') {
            const pid = managed.qemu;
            const timer = setInterval(() => { if (!isProcessAlive(pid)) { onExit(); } }, 2000);
            managed.unwatch = () => clearInterval(timer);
        } else {
            const proc = managed.qemu;
            proc.once('exit', onExit);
            managed.unwatch = () => proc.off('exit', onExit);
        }
    }

    private async _waitForBoot(port: number, timeout = 60000): Promise<void> {
        this._log(`Waiting for firmware boot message on port ${port}...`);
        const start = Date.now();
        while (Date.now() - start < timeout) {
            try {
                await new Promise<void>((resolve, reject) => {
                    const socket = net.createConnection(port, 'localhost');
                    let received = '';
                    socket.on('data', (data) => {
                        received += data.toString();
                        if (received.includes('<SDK Home>') || received.includes('<Launcher>') || received.includes('Ready for communication')) {
                            socket.destroy(); resolve();
                        }
                    });
                    socket.on('error', reject);
                    socket.setTimeout(5000, () => { socket.destroy(); reject(new Error('Boot wait timeout')); });
                });
                this._log('Firmware ready.');
                return;
            } catch (err) {
                await new Promise(r => setTimeout(r, 1000));
            }
        }
        throw new Error(t('emulator.error.bootTimeout'));
    }

    async stop(platform: Platform): Promise<void> {
        const managed = this._emulators.get(platform);
        if (!managed) return;

        this._emitState(platform, 'stopping');
        managed.unwatch?.();
        managed.phone.dispose();

        const killProc = (p: cp.ChildProcess | number) => {
            const pid = typeof p === 'number' ? p : p.pid;
            if (pid) try { process.kill(pid, 'SIGKILL'); } catch (e) {}
        };

        killProc(managed.qemu);
        killProc(managed.pypkjs);
        killProc(managed.websockify);

        await this._updatePebbleStateFile(platform, null);
        this._emulators.delete(platform);
        this._saveInternalState();
        
        this._emitState(platform, 'stopped');
        this._log(`${platform} emulator stopped.`);
    }

    isRunning(platform: Platform): boolean { return this._emulators.has(platform); }
    getInfo(platform: Platform): EmulatorInfo { return this._emulators.get(platform)?.info ?? { platform, state: 'stopped' }; }
    allRunning(): EmulatorInfo[] { return Array.from(this._emulators.values()).map(e => e.info); }
    getVncWsPort(platform: Platform): number | undefined { return this._emulators.get(platform)?.info.vncWsPort; }

    private async _sendToQemu(platform: Platform, protocol: QemuProtocol, payload: Buffer): Promise<void> {
        await this._emulators.get(platform)?.phone.sendQemu(protocol, payload);
    }

    private async _sendPebbleProtocol(platform: Platform, endpoint: number, payload: Buffer): Promise<void> {
        await this._emulators.get(platform)?.phone.sendToWatch(endpoint, payload);
    }

    async installApp(platform: Platform, pbwPath: string): Promise<void> {
        const managed = this._emulators.get(platform);
        if (!managed) { throw new Error(t('emulator.error.notRunning', platform)); }
        this._log(`Installing ${path.basename(pbwPath)} on ${platform}...`);
        await managed.phone.install(await fsPromises.readFile(pbwPath));
        this._log(`Installed ${path.basename(pbwPath)} on ${platform}.`);
    }

    streamLogs(platform: Platform, onLine: (line: string) => void): vscode.Disposable {
        const managed = this._emulators.get(platform);
        if (!managed) { throw new Error(t('emulator.error.notRunning', platform)); }
        const { phone } = managed;
        const time = () => new Date().toLocaleTimeString([], { hour12: false });

        const onPacket = (endpoint: number, payload: Buffer) => {
            const log = endpoint === APP_LOG_ENDPOINT ? parseAppLog(payload) : undefined;
            if (log) { onLine(`[${time()}] ${log.filename}:${log.line}> ${log.message}`); }
        };
        const onPhoneLog = (text: string) => onLine(`[${time()}] pkjs> ${text}`);
        phone.on('packet', onPacket);
        phone.on('phoneLog', onPhoneLog);
        phone.sendToWatch(APP_LOG_ENDPOINT, Buffer.from([1])).catch(err => this._log(`Failed to enable app logs: ${err.message}`));

        return { dispose: () => { phone.off('packet', onPacket); phone.off('phoneLog', onPhoneLog); } };
    }

    async pressButton(platform: Platform, button: string, action: 'click' | 'push' | 'release' = 'click'): Promise<void> {
        const buttonMap: Record<string, number> = { 'back': 1, 'up': 2, 'select': 4, 'down': 8 };
        const state = action === 'release' ? 0 : buttonMap[button];
        const payload = Buffer.from([state]);
        if (action === 'click') {
            await this._sendToQemu(platform, QemuProtocol.Button, payload);
            await new Promise(resolve => setTimeout(resolve, 100));
            await this._sendToQemu(platform, QemuProtocol.Button, Buffer.from([0]));
        } else {
            await this._sendToQemu(platform, QemuProtocol.Button, payload);
        }
    }

    async setTime(platform: Platform, date: Date): Promise<void> {
        const unixTime = Math.floor(date.getTime() / 1000);
        const utcOffset = -date.getTimezoneOffset();
        const tzName = "UTC" + (utcOffset >= 0 ? "+" : "") + Math.floor(utcOffset / 60);
        const tzNameBuf = Buffer.from(tzName);
        const payload = Buffer.alloc(1 + 4 + 2 + 1 + tzNameBuf.length);
        let offset = 0;
        payload.writeUInt8(0x03, offset); offset += 1;
        payload.writeUInt32BE(unixTime, offset); offset += 4;
        payload.writeInt16BE(utcOffset, offset); offset += 2;
        payload.writeUInt8(tzNameBuf.length, offset); offset += 1;
        tzNameBuf.copy(payload, offset);
        await this._sendPebbleProtocol(platform, 0x0b, payload);
    }

    async setBattery(platform: Platform, level: number, charging: boolean): Promise<void> {
        await this._sendToQemu(platform, QemuProtocol.Battery, Buffer.from([level, charging ? 1 : 0]));
    }

    async setBluetooth(platform: Platform, connected: boolean): Promise<void> {
        await this._sendToQemu(platform, QemuProtocol.BluetoothConnection, Buffer.from([connected ? 1 : 0]));
    }

    dispose(): void {
        for (const e of this._emulators.values()) { e.unwatch?.(); e.phone.dispose(); }
        this._outputChannel.dispose();
        this.removeAllListeners();
    }

    private _emitState(platform: Platform, state: EmulatorState): void {
        this.emit('stateChange', { platform, state });
    }
}
