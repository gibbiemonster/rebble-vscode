import * as vscode from 'vscode';
import { t } from '../l10n';
import { ActiveProject } from '../services/activeProject';
import { PebbleCli } from '../services/pebbleCli';

const DECLINED_KEY = 'rebble.upgradeDeclined';

export async function upgradeProjectCommand(cli: PebbleCli, project: ActiveProject): Promise<void> {
    const folder = project.legacyFolder;
    if (!folder) {
        vscode.window.showInformationMessage(t('upgrade.nothingToUpgrade'));
        return;
    }

    const upgrade = t('upgrade.confirm.button');
    const choice  = await vscode.window.showWarningMessage(
        t('upgrade.confirm.message', folder.name),
        { modal: true, detail: t('upgrade.confirm.detail', 'pebble convert-project', 'wscript.backup') },
        upgrade,
    );
    if (choice !== upgrade) { return; }

    try {
        await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: t('upgrade.progress', folder.name) },
            () => cli.run(['convert-project'], folder.uri.fsPath),
        );
    } catch (err) {
        vscode.window.showErrorMessage(t('upgrade.failed', err instanceof Error ? err.message : String(err)));
        return;
    }
    await project.refresh();

    const openProject = t('upgrade.done.openProject');
    if (await vscode.window.showInformationMessage(t('upgrade.done.message', folder.name), openProject) === openProject) {
        await vscode.commands.executeCommand('rebble.project.openSettings');
    }
}

export async function offerProjectUpgrade(context: vscode.ExtensionContext, folder: vscode.WorkspaceFolder): Promise<void> {
    if (context.workspaceState.get<boolean>(DECLINED_KEY)) { return; }

    const upgrade = t('upgrade.offer.upgrade');
    const dontAsk = t('upgrade.offer.dontAskAgain');
    const choice  = await vscode.window.showInformationMessage(t('upgrade.offer.message', folder.name), upgrade, dontAsk);
    if (choice === upgrade) {
        await vscode.commands.executeCommand('rebble.upgradeProject');
    } else if (choice === dontAsk) {
        await context.workspaceState.update(DECLINED_KEY, true);
    }
}
