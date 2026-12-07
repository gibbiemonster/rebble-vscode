import { t } from '../../l10n';
import { ByteQueue } from './byteQueue';

const RFB_VERSION   = 'RFB 003.008\n';
const SECURITY_NONE = 1;

const ENCODING_RAW            = 0;
const ENCODING_DESKTOP_RESIZE = -223;

const MSG_FRAMEBUFFER_UPDATE = 0;
const MSG_SET_COLOUR_MAP     = 1;
const MSG_BELL               = 2;
const MSG_PEBBLE_SCT         = 3;

const FIRST_FRAME_POLL_MS = 500;

type Phase = 'version' | 'security-types' | 'security-result' | 'server-init' | 'messages';

export interface RfbCallbacks {
    onOpen(): void;
    onFirstFrame(): void;
    onError(message: string): void;
    onClose(): void;
}

export class RfbConnection {
    private readonly _ws: WebSocket;
    private readonly _ctx: CanvasRenderingContext2D;
    private readonly _queue = new ByteQueue();
    private _phase: Phase = 'version';
    private _fb: Framebuffer | undefined;
    private _pollTimer: number | undefined;
    private _renderPending = false;
    private _painted = false;
    private _closed = false;

    constructor(
        port: number,
        private readonly _canvas: HTMLCanvasElement,
        private readonly _callbacks: RfbCallbacks,
    ) {
        this._ctx = _canvas.getContext('2d')!;

        this._ws = new WebSocket(`ws://localhost:${port}`);
        this._ws.binaryType = 'arraybuffer';
        this._ws.onopen    = () => _callbacks.onOpen();
        this._ws.onclose   = () => { this._stop(); _callbacks.onClose(); };
        this._ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
            this._queue.push(new Uint8Array(e.data));
            while (this._step()) {}
        };
    }

    close(): void {
        this._ws.onclose   = null;
        this._ws.onmessage = null;
        this._stop();
        this._ws.close();
    }

    private _stop(): void {
        this._closed = true;
        clearInterval(this._pollTimer);
    }

    private _step(): boolean {
        const q = this._queue;
        switch (this._phase) {
            case 'version':
                if (!q.has(12)) { return false; }
                q.skip(12);
                this._send(new TextEncoder().encode(RFB_VERSION));
                this._phase = 'security-types';
                return true;

            case 'security-types': {
                if (!q.has(1)) { return false; }
                const count = q.u8(0);
                if (!q.has(1 + count)) { return false; }
                q.skip(1);
                const types = Array.from(q.take(count));
                this._send(Uint8Array.of(types.includes(SECURITY_NONE) ? SECURITY_NONE : types[0]));
                this._phase = 'security-result';
                return true;
            }

            case 'security-result':
                if (!q.has(4)) { return false; }
                if (q.u32(0) !== 0) {
                    this._callbacks.onError(t('emulator.screen.vncAuthFailed'));
                    this._ws.close();
                    return false;
                }
                q.skip(4);
                this._send(Uint8Array.of(1));
                this._phase = 'server-init';
                return true;

            case 'server-init': {
                if (!q.has(24)) { return false; }
                const nameLen = q.u32(20);
                if (!q.has(24 + nameLen)) { return false; }
                this._resize(q.u16(0), q.u16(2));
                q.skip(24 + nameLen);

                this._sendSetPixelFormat();
                this._sendSetEncodings();
                this._requestUpdate(false);
                this._pollTimer = window.setInterval(() => {
                    if (!this._painted) { this._requestUpdate(false); }
                }, FIRST_FRAME_POLL_MS);
                this._phase = 'messages';
                return true;
            }

            case 'messages':
                if (!q.has(1)) { return false; }
                switch (q.u8(0)) {
                    case MSG_FRAMEBUFFER_UPDATE: return this._readFramebufferUpdate();
                    case MSG_SET_COLOUR_MAP:     return this._readSetColourMap();
                    case MSG_BELL:               q.skip(1); return true;
                    case MSG_PEBBLE_SCT:         return this._readPebbleSct();
                    default:
                        this._ws.close();
                        return false;
                }
        }
    }

    private _readFramebufferUpdate(): boolean {
        const q = this._queue;
        if (!q.has(4)) { return false; }
        const rectCount = q.u16(2);

        let size = 4;
        for (let i = 0; i < rectCount; i++) {
            if (!q.has(size + 12)) { return false; }
            const w        = q.u16(size + 4);
            const h        = q.u16(size + 6);
            const encoding = q.i32(size + 8);
            if (encoding === ENCODING_DESKTOP_RESIZE) {
                size += 12;
            } else if (encoding === ENCODING_RAW) {
                size += 12 + w * h * 4;
            } else {
                this._ws.close();
                return false;
            }
        }
        if (!q.has(size)) { return false; }

        q.skip(4);
        let changed = false;
        for (let i = 0; i < rectCount; i++) {
            const x        = q.u16(0);
            const y        = q.u16(2);
            const w        = q.u16(4);
            const h        = q.u16(6);
            const encoding = q.i32(8);
            q.skip(12);

            if (encoding === ENCODING_DESKTOP_RESIZE) {
                this._resize(w, h);
                continue;
            }
            const pixels = q.take(w * h * 4);
            if (w > 0 && h > 0) {
                this._fb?.blit(x, y, w, h, pixels);
                changed = true;
            }
        }

        if (changed) { this._scheduleRender(); }
        return true;
    }

    private _readSetColourMap(): boolean {
        const q = this._queue;
        if (!q.has(6)) { return false; }
        const size = 6 + q.u16(4) * 6;
        if (!q.has(size)) { return false; }
        q.skip(size);
        return true;
    }

    private _readPebbleSct(): boolean {
        const q = this._queue;
        if (!q.has(8)) { return false; }
        const size = 8 + q.u32(4);
        if (!q.has(size)) { return false; }
        q.skip(size);
        return true;
    }

    private _resize(width: number, height: number): void {
        this._fb = new Framebuffer(width, height);
        this._canvas.width  = width;
        this._canvas.height = height;
    }

    private _scheduleRender(): void {
        if (this._renderPending) { return; }
        this._renderPending = true;
        requestAnimationFrame(() => {
            this._renderPending = false;
            if (this._closed || !this._fb) { return; }

            this._paint(this._fb);
            if (!this._painted) {
                this._painted = true;
                clearInterval(this._pollTimer);
                this._callbacks.onFirstFrame();
            }
            this._requestUpdate(true);
        });
    }

    private _paint(fb: Framebuffer): void {
        this._ctx.putImageData(fb.image, 0, 0);
    }

    private _send(data: ArrayBuffer | Uint8Array<ArrayBuffer>): void {
        if (this._ws.readyState === WebSocket.OPEN) {
            this._ws.send(data);
        }
    }

    private _sendSetPixelFormat(): void {
        const msg = new DataView(new ArrayBuffer(20));
        msg.setUint8(0, 0);
        msg.setUint8(4, 32);
        msg.setUint8(5, 24);
        msg.setUint8(6, 0);
        msg.setUint8(7, 1);
        msg.setUint16(8, 255);
        msg.setUint16(10, 255);
        msg.setUint16(12, 255);
        msg.setUint8(14, 0);
        msg.setUint8(15, 8);
        msg.setUint8(16, 16);
        this._send(msg.buffer);
    }

    private _sendSetEncodings(): void {
        const msg = new DataView(new ArrayBuffer(12));
        msg.setUint8(0, 2);
        msg.setUint16(2, 2);
        msg.setInt32(4, ENCODING_RAW);
        msg.setInt32(8, ENCODING_DESKTOP_RESIZE);
        this._send(msg.buffer);
    }

    private _requestUpdate(incremental: boolean): void {
        if (!this._fb) { return; }
        const msg = new DataView(new ArrayBuffer(10));
        msg.setUint8(0, 3);
        msg.setUint8(1, incremental ? 1 : 0);
        msg.setUint16(2, 0);
        msg.setUint16(4, 0);
        msg.setUint16(6, this._fb.width);
        msg.setUint16(8, this._fb.height);
        this._send(msg.buffer);
    }
}

class Framebuffer {
    readonly image: ImageData;
    private readonly _pixels: Uint32Array;

    constructor(readonly width: number, readonly height: number) {
        const memory = new ArrayBuffer(width * height * 4);
        this._pixels = new Uint32Array(memory);
        this.image   = new ImageData(new Uint8ClampedArray(memory), width, height);
    }

    blit(x: number, y: number, w: number, h: number, src: Uint8Array): void {
        let s = 0;
        for (let row = 0; row < h; row++) {
            let d = (y + row) * this.width + x;
            for (let col = 0; col < w; col++, s += 4, d++) {
                this._pixels[d] = 0xFF000000 | (src[s + 2] << 16) | (src[s + 1] << 8) | src[s];
            }
        }
    }
}
