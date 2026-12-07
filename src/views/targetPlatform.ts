import * as vscode from 'vscode';
import { ALL_PLATFORMS, PLATFORMS } from '../data/platforms';
import { Platform } from '../types';
import { t } from '../l10n';

export class TargetPlatform implements vscode.Disposable {
    private static readonly _key = 'rebble.targetPlatform';
    private readonly _item: vscode.StatusBarItem;

    constructor(private readonly context: vscode.ExtensionContext) {
        this._item = vscode.window.createStatusBarItem('rebble.targetPlatform', vscode.StatusBarAlignment.Left, 0);
        this._item.name    = t('emulator.target.name');
        this._item.command = 'rebble.selectTarget';
        this._render();
    }

    set visible(visible: boolean) {
        if (visible) { this._item.show(); } else { this._item.hide(); }
    }

    get platform(): Platform {
        const stored = this.context.workspaceState.get<Platform>(TargetPlatform._key);
        if (stored && ALL_PLATFORMS.includes(stored)) { return stored; }
        return vscode.workspace.getConfiguration('rebble').get<Platform>('defaultPlatform', 'basalt');
    }

    async set(platform: Platform): Promise<void> {
        await this.context.workspaceState.update(TargetPlatform._key, platform);
        this._render();
    }

    private _render(): void {
        const platform = this.platform;
        this._item.text    = `$(watch) ${platform}`;
        this._item.tooltip = t('emulator.target.tooltip', PLATFORMS[platform].model, platform);
    }

    dispose(): void {
        this._item.dispose();
    }
}
