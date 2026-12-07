import * as vscode from 'vscode';

import { EmulatorInfo, Platform } from './shared';

export * from './shared';

export interface IEmulatorService extends vscode.Disposable {
    on(event: 'stateChange', listener: (info: EmulatorInfo) => void): this;
    off(event: 'stateChange', listener: (info: EmulatorInfo) => void): this;
    
    start(platform: Platform): Promise<void>;
    stop(platform: Platform): Promise<void>;
    isRunning(platform: Platform): boolean;
    getInfo(platform: Platform): EmulatorInfo;
    allRunning(): EmulatorInfo[];
    getVncWsPort(platform: Platform): number | undefined;

    installApp(platform: Platform, pbwPath: string): Promise<void>;
    streamLogs(platform: Platform, onLine: (line: string) => void): vscode.Disposable;
    pressButton(platform: Platform, button: string, action: 'push' | 'release' | 'click'): Promise<void>;
    setTime(platform: Platform, date: Date): Promise<void>;
    setBattery(platform: Platform, level: number, charging: boolean): Promise<void>;
    setBluetooth(platform: Platform, connected: boolean): Promise<void>;
}

export interface PebbleEmulatorStateFile {
    [platform: string]: {
        [version: string]: PebbleEmulatorEntry;
    };
}

export interface PebbleEmulatorEntry {
    qemu: {
        pid: number;
        port: number;
        serial: number;
        gdb: number;
        monitor: number;
        vnc: boolean;
        vnc_display: number;
        vnc_tcp_port: number;
    };
    pypkjs: {
        pid: number;
        port: number;
    };
    websockify?: {
        pid: number;
        port?: number;
    };
    version: string;
}

export interface InternalEmulatorState {
    [platform: string]: ManagedEmulatorPersistentData;
}

export interface ManagedEmulatorPersistentData {
    qemuPid: number;
    pypkjsPid: number;
    websockifyPid: number;
    qemuPorts: QemuPorts;
    pypkjsPort: number;
    websockifyPort: number;
    version: string;
    info: EmulatorInfo;
}

export interface QemuPorts {
    qemu: number;
    serial: number;
    gdb: number;
    monitor: number;
    vncDisplay: number;
    vncTcp: number;
}

export enum QemuProtocol {
    SPP = 1,
    Tap = 2,
    BluetoothConnection = 3,
    Compass = 4,
    Battery = 5,
    Accel = 6,
    Button = 8,
    TimeFormat = 9,
    TimelinePeek = 10,
    ContentSize = 11
}


export type SidebarWebviewOutbound =
    | { type: 'start'; platform: Platform }
    | { type: 'stop'; platform: Platform }
    | { type: 'show'; platform: Platform }
    | { type: 'setTimeBulk'; platforms: Platform[]; iso: string }
    | { type: 'setBatteryBulk'; platforms: Platform[]; level: number; charging: boolean }
    | { type: 'setBluetoothBulk'; platforms: Platform[]; connected: boolean }
    | { type: 'installAppBulk'; platforms: Platform[] };

export type SidebarWebviewInbound =
    | { type: 'update'; emulators: EmulatorInfo[] };
