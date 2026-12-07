import { t } from '../../l10n';
import { EmulatorState } from '../../types/shared';
import { RfbConnection } from './rfb';

const MAX_RETRIES    = 8;
const RETRY_DELAY_MS = 1000;

export interface ScreenElements {
    canvas: HTMLCanvasElement;
    statusText: HTMLElement;
    reconnectBtn: HTMLButtonElement;
}

export class EmulatorScreen {
    private _connection: RfbConnection | undefined;
    private _retryTimer: number | undefined;
    private _port: number | undefined;
    private _retries = 0;
    private _running = false;

    constructor(private readonly _el: ScreenElements, requestPort: () => void) {
        _el.reconnectBtn.addEventListener('click', () => {
            this._retries = 0;
            if (this._port) { this._open(); } else { requestPort(); }
        });
    }

    setState(state: EmulatorState): void {
        this._running = state === 'running';
        if (this._running) { return; }

        this._disconnect();
        this._showStatus(
            state === 'starting' ? t('emulator.screen.starting') :
            state === 'stopping' ? t('emulator.screen.stopping') :
            t('emulator.screen.stopped')
        );
    }

    connect(port: number): void {
        this._port    = port;
        this._retries = 0;
        this._open();
    }

    private _open(): void {
        this._disconnect();
        this._showStatus(this._retries === 0
            ? t('emulator.screen.connecting')
            : t('emulator.screen.reconnecting', this._retries, MAX_RETRIES));

        this._connection = new RfbConnection(this._port!, this._el.canvas, {
            onOpen: () => {
                this._retries = 0;
                this._showStatus(t('emulator.screen.starting'));
            },
            onFirstFrame: () => {
                this._el.canvas.classList.add('visible');
                this._showStatus('');
            },
            onError: message => this._showStatus(message),
            onClose: () => this._onClose(),
        });
    }

    private _onClose(): void {
        this._connection = undefined;
        this._el.canvas.classList.remove('visible');

        if (this._running && this._retries < MAX_RETRIES) {
            this._retries++;
            this._retryTimer = window.setTimeout(() => this._open(), RETRY_DELAY_MS);
        } else {
            this._retries = 0;
            this._showStatus(t('emulator.screen.disconnected'), this._running);
        }
    }

    private _disconnect(): void {
        clearTimeout(this._retryTimer);
        this._connection?.close();
        this._connection = undefined;
        this._el.canvas.classList.remove('visible');
    }

    private _showStatus(text: string, offerReconnect = false): void {
        this._el.statusText.textContent = text;
        this._el.reconnectBtn.classList.toggle('visible', offerReconnect);
    }
}
