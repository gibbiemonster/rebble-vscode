import * as cp from 'child_process';
import { Platform } from '../types';
import { isVersionAtLeast } from '../utils';

const NEW_QEMU_CLI_MIN_VERSION = '7.0';

const NEW_BOARDS_MIN_SDK_VERSION = '4.9.149';

const GDB_ARCHITECTURES: Record<string, string> = {
    'cortex-m3':  'armv7e-m',
    'cortex-m4':  'armv7e-m',
    'cortex-m33': 'armv8-m.main',
};

export function platformCpu(platform: Platform, sdkVersion: string): string {
    const newBoards = isVersionAtLeast(sdkVersion, NEW_BOARDS_MIN_SDK_VERSION);
    switch (platform) {
        case 'aplite': return 'cortex-m3';
        case 'emery':
        case 'gabbro': return newBoards ? 'cortex-m33' : 'cortex-m4';
        default:       return 'cortex-m4';
    }
}

export function gdbArchitecture(platform: Platform, sdkVersion: string): string {
    return GDB_ARCHITECTURES[platformCpu(platform, sdkVersion)];
}

export interface QemuVersionInfo {
    raw: string | null;
    usesNewCli: boolean;
}

export async function detectQemuVersion(qemuBin: string, env: NodeJS.ProcessEnv): Promise<QemuVersionInfo> {
    const raw = await new Promise<string | null>(resolve => {
        cp.execFile(qemuBin, ['--version'], { env }, (err, stdout) => {
            if (err) { resolve(null); return; }
            const match = /version\s+([\d.]+)/i.exec(stdout.toString());
            resolve(match ? match[1] : null);
        });
    });
    return { raw, usesNewCli: raw !== null && isVersionAtLeast(raw, NEW_QEMU_CLI_MIN_VERSION) };
}

export class QemuCli {
    constructor(private readonly _versionInfo: QemuVersionInfo) {}

    get versionInfo(): QemuVersionInfo { return this._versionInfo; }
    get usesNewCli(): boolean { return this._versionInfo.usesNewCli; }

    tcpServerChardev(port: number): string {
        return this.usesNewCli
            ? `tcp::${port},server=on,wait=off`
            : `tcp::${port},server,nowait`;
    }

    firmwareArgs(file: string): string[] {
        return [this.usesNewCli ? '-kernel' : '-pflash', file];
    }

    platformArgs(platform: Platform, spiFlash: string, sdkVersion: string): string[] {
        const newBoards = isVersionAtLeast(sdkVersion, NEW_BOARDS_MIN_SDK_VERSION);
        const spiPflash = this.usesNewCli
            ? ['-drive', `if=none,id=spi-flash,file=${spiFlash},format=raw`]
            : ['-pflash', spiFlash];
        const newMtdFlash = ['-drive', `if=mtd,format=raw,file=${spiFlash}`];
        const audioArgs = newBoards ? ['-audio', 'driver=none,id=audio0'] : [];
        const legacyEmeryMachine = isVersionAtLeast(sdkVersion, '4.9') ? 'pebble-snowy-emery-bb' : 'pebble-robert-bb';
        const cpu = ['-cpu', platformCpu(platform, sdkVersion)];

        const args: Record<Platform, string[]> = {
            aplite:  ['-machine', 'pebble-bb2',      ...cpu, '-mtdblock', spiFlash],
            basalt:  ['-machine', 'pebble-snowy-bb', ...cpu, ...spiPflash],
            chalk:   ['-machine', 'pebble-s4-bb',    ...cpu, ...spiPflash],
            diorite: ['-machine', 'pebble-silk-bb',  ...cpu, '-mtdblock', spiFlash],
            emery: newBoards
                ? ['-machine', 'pebble-emery', ...cpu, ...newMtdFlash, ...audioArgs]
                : ['-machine', legacyEmeryMachine, ...cpu, ...spiPflash],
            gabbro: newBoards
                ? ['-machine', 'pebble-gabbro', ...cpu, ...newMtdFlash]
                : ['-machine', 'pebble-spalding-gabbro-bb', ...cpu, ...spiPflash],
        };
        return args[platform];
    }
}
