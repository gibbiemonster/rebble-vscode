import { EventEmitter } from 'events';
import { t } from '../l10n';

const enum Opcode {
    FromWatch     = 0x00,
    ToWatch       = 0x01,
    PhoneLog      = 0x02,
    Install       = 0x04,
    InstallStatus = 0x05,
    Qemu          = 0x0b,
}

const CONNECT_ATTEMPTS = 10;
const INSTALL_TIMEOUT_MS = 60000;

export class PypkjsClient extends EventEmitter {
    private _socket?: Promise<WebSocket>;
    private readonly _installs: ((status: number) => void)[] = [];
    private _disposed = false;

    constructor(private readonly port: number) {
        super();
    }

    async sendToWatch(endpoint: number, payload: Buffer): Promise<void> {
        const packet = Buffer.alloc(4 + payload.length);
        packet.writeUInt16BE(payload.length, 0);
        packet.writeUInt16BE(endpoint, 2);
        payload.copy(packet, 4);
        await this._send(Opcode.ToWatch, packet);
    }

    async sendQemu(protocol: number, payload: Buffer): Promise<void> {
        await this._send(Opcode.Qemu, Buffer.concat([Buffer.from([protocol]), payload]));
    }

    async install(pbw: Buffer): Promise<void> {
        const status = new Promise<number>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(t('emulator.error.installTimeout'))), INSTALL_TIMEOUT_MS);
            this._installs.push(s => { clearTimeout(timer); resolve(s); });
        });
        await this._send(Opcode.Install, pbw);
        if (await status !== 0) { throw new Error(t('emulator.error.installRejected')); }
    }

    dispose(): void {
        this._disposed = true;
        this._socket?.then(ws => ws.close(), () => undefined);
        this._socket = undefined;
        this.removeAllListeners();
    }

    private async _send(opcode: Opcode, body: Buffer): Promise<void> {
        const ws = await this._connect();
        ws.send(Buffer.concat([Buffer.from([opcode]), body]));
    }

    private _connect(): Promise<WebSocket> {
        if (this._disposed) { return Promise.reject(new Error(t('emulator.error.connectionClosed'))); }
        return this._socket ??= this._open().catch(err => {
            this._socket = undefined;
            throw err;
        });
    }

    private async _open(): Promise<WebSocket> {
        for (let attempt = 1; ; attempt++) {
            try {
                return await new Promise<WebSocket>((resolve, reject) => {
                    const ws = new WebSocket(`ws://127.0.0.1:${this.port}/`);
                    let open = false;
                    ws.binaryType = 'arraybuffer';
                    ws.onopen    = () => { open = true; resolve(ws); };
                    ws.onerror   = () => reject(new Error(t('emulator.error.pypkjsUnreachable', this.port)));
                    ws.onmessage = e => this._onMessage(Buffer.from(e.data as ArrayBuffer));
                    ws.onclose   = () => {
                        if (!open) { return; }
                        this._socket = undefined;
                        this._installs.splice(0).forEach(done => done(1));
                    };
                });
            } catch (err) {
                if (attempt >= CONNECT_ATTEMPTS || this._disposed) { throw err; }
                await new Promise(r => setTimeout(r, 500));
            }
        }
    }

    private _onMessage(message: Buffer): void {
        if (message.length === 0) { return; }
        const body = message.subarray(1);
        switch (message[0]) {
            case Opcode.FromWatch:
                if (body.length >= 4) { this.emit('packet', body.readUInt16BE(2), body.subarray(4, 4 + body.readUInt16BE(0))); }
                break;
            case Opcode.PhoneLog:
                this.emit('phoneLog', body.toString('utf8'));
                break;
            case Opcode.InstallStatus:
                this._installs.shift()?.(body.length >= 4 ? body.readUInt32BE(0) : 1);
                break;
        }
    }
}

export const APP_LOG_ENDPOINT = 2006;

export interface AppLogMessage {
    level: number;
    filename: string;
    line: number;
    message: string;
}

export function parseAppLog(payload: Buffer): AppLogMessage | undefined {
    if (payload.length < 40) { return undefined; }
    const length = payload[21];
    const cstring = (b: Buffer) => b.toString('utf8', 0, b.indexOf(0) >= 0 ? b.indexOf(0) : b.length);
    return {
        level:    payload[20],
        line:     payload.readUInt16BE(22),
        filename: cstring(payload.subarray(24, 40)),
        message:  cstring(payload.subarray(40, 40 + length)),
    };
}
