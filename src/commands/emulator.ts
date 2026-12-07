import * as vscode from 'vscode';
import { EmulatorService } from '../services/emulatorService';
import { ALL_PLATFORMS, PLATFORMS } from '../data/platforms';
import { Platform } from '../types';
import { EmulatorPanel } from '../views/panels/emulatorPanel';
import { TargetPlatform } from '../views/targetPlatform';
import { t } from '../l10n';

export async function startEmulatorCommand(
    emulator: EmulatorService,
    context: vscode.ExtensionContext,
    platform?: Platform
): Promise<void> {
    const target = platform ?? await pickPlatform(t('emulator.pick.start'));
    if (!target) { return; }

    if (emulator.isRunning(target)) {
        vscode.window.showInformationMessage(t('emulator.alreadyRunning', target));
        EmulatorPanel.createOrShow(context, emulator, target);
        return;
    }

    EmulatorPanel.createOrShow(context, emulator, target);

    await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: t('emulator.starting', target), cancellable: false },
        () => emulator.start(target)
    );
}

export async function stopEmulatorCommand(
    emulator: EmulatorService,
    platform?: Platform
): Promise<void> {
    const running = emulator.allRunning();
    if (running.length === 0) {
        vscode.window.showInformationMessage(t('emulator.noneRunning'));
        return;
    }

    const target = platform
        ?? (running.length === 1
            ? running[0].platform
            : await pickPlatform(t('emulator.pick.stop'), running.map(i => i.platform)));

    if (!target) { return; }
    await emulator.stop(target);
    vscode.window.showInformationMessage(t('emulator.stopped', target));
}

export async function showEmulatorCommand(
    emulator: EmulatorService,
    context: vscode.ExtensionContext,
    platform?: Platform
): Promise<void> {
    const running = emulator.allRunning();

    let target: Platform | undefined = platform;
    if (!target) {
        if (running.length === 0) {
            return startEmulatorCommand(emulator, context);
        }
        target = running.length === 1
            ? running[0].platform
            : await pickPlatform(t('emulator.pick.show'), running.map(i => i.platform));
    }

    if (!target) { return; }
    EmulatorPanel.createOrShow(context, emulator, target);
}

export async function runOnEmulatorCommand(
    folder: vscode.WorkspaceFolder | undefined,
    noDebug: boolean,
    platform?: Platform,
): Promise<void> {
    const config: vscode.DebugConfiguration = {
        type:    'rebble',
        request: 'launch',
        name:    platform
            ? noDebug ? t('debug.config.runOn', platform) : t('debug.config.debugOn', platform)
            : noDebug ? t('debug.config.run') : t('debug.config.debug'),
        ...(platform ? { platform } : {}),
    };
    await vscode.debug.startDebugging(folder, config, { noDebug });
}

export async function selectTargetCommand(target: TargetPlatform): Promise<void> {
    const picked = await pickPlatform(t('emulator.pick.target', target.platform));
    if (picked) { await target.set(picked); }
}

export async function pickPlatform(
    placeholder: string,
    candidates: Platform[] = [...ALL_PLATFORMS]
): Promise<Platform | undefined> {
    const items = candidates.map(p => ({
        label:       p,
        description: PLATFORMS[p].label,
        value:       p,
    }));
    const picked = await vscode.window.showQuickPick(items, { placeHolder: placeholder });
    return picked?.value;
}
