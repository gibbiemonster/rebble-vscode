import * as vscode from 'vscode';
import { EmulatorService } from '../../services/emulatorService';
import { EmulatorInfo, EmulatorWebviewInbound, EmulatorWebviewOutbound, Platform } from '../../types';
import { BasePanel } from './basePanel';
import { emulatorPanelBody } from './emulatorPanel.html';
import { renderWebview } from './webview';
import { t } from '../../l10n';

type SendToAll = Extract<EmulatorWebviewOutbound, { type: 'sendToAll' }>;

export class EmulatorPanel extends BasePanel<EmulatorWebviewInbound, EmulatorWebviewOutbound> {
    static readonly viewType = 'rebble.emulatorPanel';
    private static readonly _panels = new Map<Platform, EmulatorPanel>();

    static createOrShow(
        context: vscode.ExtensionContext,
        emulator: EmulatorService,
        platform: Platform
    ): EmulatorPanel {
        const existing = EmulatorPanel._panels.get(platform);
        if (existing) {
            existing.reveal();
            return existing;
        }
        const panel = new EmulatorPanel(context.extensionUri, emulator, platform);
        EmulatorPanel._panels.set(platform, panel);
        return panel;
    }

    private constructor(
        extensionUri: vscode.Uri,
        private readonly emulator: EmulatorService,
        private readonly platform: Platform
    ) {
        super(EmulatorPanel.viewType, t('emulator.panel.title', platform), vscode.ViewColumn.Beside, extensionUri);

        const webview = this.panel.webview;
        webview.html = renderWebview(webview, extensionUri, {
            title:      platform,
            script:     'emulator',
            stylesheet: 'emulator',
            body:       emulatorPanelBody(platform),
            data: {
                platform,
                framesUri: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'frames')).toString(),
            },
            connectSrc: ['ws://localhost:*'],
        });

        const onStateChange = (info: EmulatorInfo) => {
            if (info.platform === platform) { this._sendState(info); }
        };
        emulator.on('stateChange', onStateChange);
        this.track({ dispose: () => emulator.off('stateChange', onStateChange) });
        this.track({ dispose: () => EmulatorPanel._panels.delete(platform) });
    }

    protected async onMessage(msg: EmulatorWebviewOutbound): Promise<void> {
        const { emulator, platform } = this;
        switch (msg.type) {
            case 'ready':        this._sendState(emulator.getInfo(platform)); break;
            case 'reconnect':    this._sendState(emulator.getInfo(platform)); break;
            case 'button':       await emulator.pressButton(platform, msg.button, msg.action); break;
            case 'setTime':      await emulator.setTime(platform, new Date(msg.iso)); break;
            case 'setBattery':   await emulator.setBattery(platform, msg.level, msg.charging); break;
            case 'setBluetooth': await emulator.setBluetooth(platform, msg.connected); break;
            case 'sendToAll':    await this._sendToAll(msg); break;
        }
    }

    private _sendState(info: EmulatorInfo): void {
        this.post({ type: 'state', info });
        if (info.state === 'running' && info.vncWsPort) {
            this.post({ type: 'vncPort', port: info.vncWsPort });
        }
    }

    private async _sendToAll(msg: SendToAll): Promise<void> {
        const { emulator } = this;
        await Promise.all(emulator.allRunning().map(async ({ platform }) => {
            if (msg.iso !== undefined)                { await emulator.setTime(platform, new Date(msg.iso)); }
            if (msg.batteryLevel !== undefined)       { await emulator.setBattery(platform, msg.batteryLevel, msg.batteryCharging ?? false); }
            if (msg.bluetoothConnected !== undefined) { await emulator.setBluetooth(platform, msg.bluetoothConnected); }
        }));
    }
}
