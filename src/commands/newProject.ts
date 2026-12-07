import * as os from 'os';
import * as vscode from 'vscode';
import { t } from '../l10n';
import { validateSettings } from '../services/manifestModel';
import { PebbleCli } from '../services/pebbleCli';

const LAST_PARENT_KEY = 'rebble.newProjectParent';

interface FlagItem extends vscode.QuickPickItem {
    flag: string;
}

interface KindItem extends vscode.QuickPickItem {
    flags: string[];
    options: FlagItem[];
}

function projectKinds(): KindItem[] {
    return [
        {
            label:   'C',
            detail:  t('newProject.kind.cDetail'),
            flags:   ['--c'],
            options: [
                { label: t('newProject.option.javascript'), detail: t('newProject.option.javascriptDetail', 'src/pkjs/index.js'), flag: '--javascript' },
                { label: t('newProject.option.worker'),     detail: t('newProject.option.workerDetail'),     flag: '--worker' },
                { label: t('newProject.option.simple'),     detail: t('newProject.option.simpleDetail'),     flag: '--simple' },
            ],
        },
        { label: 'Alloy',    detail: t('newProject.kind.alloyDetail'), flags: ['--alloy'], options: [] },
        { label: 'Rocky.js', detail: t('newProject.kind.rockyDetail'), flags: ['--rocky'], options: [] },
    ];
}

export async function newProjectCommand(context: vscode.ExtensionContext, cli: PebbleCli): Promise<void> {
    const title = t('newProject.title');

    const kind = await vscode.window.showQuickPick(projectKinds(), {
        title, placeHolder: t('newProject.kind.placeholder'),
    });
    if (!kind) { return; }

    let options: FlagItem[] = [];
    if (kind.options.length) {
        const picked = await vscode.window.showQuickPick(kind.options, {
            title, placeHolder: t('newProject.option.placeholder'), canPickMany: true,
        });
        if (!picked) { return; }
        options = picked;
    }

    const name = (await vscode.window.showInputBox({
        title,
        prompt:        t('newProject.name.prompt'),
        placeHolder:   t('newProject.name.placeholder', 'my-watchface'),
        validateInput: v => validateSettings({ name: v.trim() })?.message,
    }))?.trim();
    if (!name) { return; }

    const [parent] = await vscode.window.showOpenDialog({
        title:          t('newProject.location.title', name),
        openLabel:      t('newProject.location.openLabel'),
        canSelectFiles: false,
        canSelectFolders: true,
        defaultUri:     defaultParent(context),
    }) ?? [];
    if (!parent) { return; }

    const projectUri = vscode.Uri.joinPath(parent, name);
    if (await vscode.workspace.fs.stat(projectUri).then(() => true, () => false)) {
        vscode.window.showErrorMessage(t('newProject.error.exists', name, parent.fsPath));
        return;
    }

    try {
        await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: t('newProject.creating', name) },
            () => cli.run(['new-project', ...kind.flags, ...options.map(o => o.flag), name], parent.fsPath),
        );
    } catch (err) {
        vscode.window.showErrorMessage(t('newProject.error.failed', err instanceof Error ? err.message : String(err)));
        return;
    }
    await context.globalState.update(LAST_PARENT_KEY, parent.toString());

    if (!vscode.workspace.workspaceFolders?.length) {
        await vscode.commands.executeCommand('vscode.openFolder', projectUri);
        return;
    }
    const open          = t('newProject.open');
    const openNewWindow = t('newProject.openNewWindow');
    const choice = await vscode.window.showInformationMessage(t('newProject.created', name), open, openNewWindow);
    if (choice) {
        await vscode.commands.executeCommand('vscode.openFolder', projectUri, { forceNewWindow: choice === openNewWindow });
    }
}

function defaultParent(context: vscode.ExtensionContext): vscode.Uri {
    const last = context.globalState.get<string>(LAST_PARENT_KEY);
    if (last) { return vscode.Uri.parse(last); }
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder ? vscode.Uri.joinPath(folder.uri, '..') : vscode.Uri.file(os.homedir());
}
