import * as vscode from 'vscode';
import * as path from 'path';
import {
    MessageKeyItem,
    ProjectFileItem,
    ProjectFolderItem,
    ProjectGroupItem,
    ProjectRootItem,
    ProjectTreeItem,
    ResourceItem,
    GROUP_ROOTS,
} from '../views/projectTreeView';
import {
    messageKeyLabel, parseMessageKey, readMessageKeys, readResources, validateMessageKey, writeMessageKeys,
} from '../services/manifestModel';
import { ProjectManifest } from '../services/projectManifest';
import { pickAndAddResources, removeResource, resourceUri } from '../services/projectResources';
import { ProjectHomePanel } from '../views/panels/projectHomePanel';
import { ResourceManagerPanel } from '../views/panels/resourceManagerPanel';
import { t } from '../l10n';

function validateName(value: string): string | null {
    return value.trim() ? null : t('project.newFile.emptyName');
}

function targetDir(root: vscode.Uri, item: ProjectTreeItem | undefined, defaultRel: string): vscode.Uri {
    if (!item)                               { return vscode.Uri.joinPath(root, defaultRel); }
    if (item instanceof ProjectRootItem)     { return vscode.Uri.joinPath(root, defaultRel); }
    if (item instanceof ProjectGroupItem)    { return item.dirUri; }
    if (item instanceof ProjectFolderItem)   { return item.uri; }
    if (item instanceof ProjectFileItem)     { return vscode.Uri.joinPath(item.uri, '..'); }
    return vscode.Uri.joinPath(root, defaultRel);
}

export async function newCFileCommand(manifest: ProjectManifest, item?: ProjectTreeItem): Promise<void> {
    const dir = targetDir(manifest.root, item, GROUP_ROOTS.c);

    const input = await vscode.window.showInputBox({
        prompt: t('project.newFile.cPrompt'),
        placeHolder: t('project.newFile.example', 'layer_menu'),
        validateInput: validateName,
    });
    if (!input) { return; }

    const stem   = input.replace(/\.c$/i, '').trim();
    const srcUri = vscode.Uri.joinPath(dir, `${stem}.c`);
    await vscode.workspace.fs.writeFile(srcUri, Buffer.from(`#include "${stem}.h"\n`));
    await vscode.window.showTextDocument(srcUri);

    const yes  = t('common.yes');
    const also = await vscode.window.showInformationMessage(
        t('project.newFile.alsoCreateHeader', `${stem}.h`), yes, t('common.no'),
    );
    if (also === yes) {
        await _createHeader(dir, stem);
    }
}

export async function newHeaderCommand(manifest: ProjectManifest, item?: ProjectTreeItem): Promise<void> {
    const dir = targetDir(manifest.root, item, GROUP_ROOTS.c);

    const input = await vscode.window.showInputBox({
        prompt: t('project.newFile.headerPrompt'),
        placeHolder: t('project.newFile.example', 'my_module'),
        validateInput: validateName,
    });
    if (!input) { return; }

    await _createHeader(dir, input.replace(/\.h$/i, '').trim());
}

async function _createHeader(dir: vscode.Uri, stem: string): Promise<void> {
    const uri = vscode.Uri.joinPath(dir, `${stem}.h`);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(`#pragma once\n`));
    await vscode.window.showTextDocument(uri);
}

export async function newJsFileCommand(manifest: ProjectManifest, item?: ProjectTreeItem): Promise<void> {
    const dir = targetDir(manifest.root, item, GROUP_ROOTS.js);

    const input = await vscode.window.showInputBox({
        prompt: t('project.newFile.jsPrompt'),
        placeHolder: t('project.newFile.example', 'utils'),
        validateInput: validateName,
    });
    if (!input) { return; }

    const stem = input.replace(/\.(js|ts|json)$/i, '').trim();
    const uri  = vscode.Uri.joinPath(dir, `${stem}.js`);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(''));
    await vscode.window.showTextDocument(uri);
}

export async function renameProjectItemCommand(
    item: ProjectFileItem | ProjectFolderItem,
): Promise<void> {
    const oldName = path.basename(item.uri.fsPath);
    const newName = await vscode.window.showInputBox({
        prompt: t('project.rename.prompt'),
        value: oldName,
        validateInput: validateName,
    });
    if (!newName || newName === oldName) { return; }

    const parentUri = vscode.Uri.joinPath(item.uri, '..');
    const newUri    = vscode.Uri.joinPath(parentUri, newName);
    await vscode.workspace.fs.rename(item.uri, newUri);
}

export async function deleteProjectItemCommand(
    item: ProjectFileItem | ProjectFolderItem,
): Promise<void> {
    const name    = path.basename(item.uri.fsPath);
    const del     = t('project.delete.confirm');
    const confirm = await vscode.window.showWarningMessage(
        t('project.delete.message', name),
        { modal: true },
        del,
    );
    if (confirm !== del) { return; }
    await vscode.workspace.fs.delete(item.uri, { recursive: true, useTrash: true });
}

export function openProjectCommand(context: vscode.ExtensionContext, manifest: ProjectManifest): void {
    ProjectHomePanel.show(context, manifest);
}


export async function addMessageKeyCommand(manifest: ProjectManifest): Promise<void> {
    const keys  = readMessageKeys(await manifest.read());
    const entry = await vscode.window.showInputBox({
        title:         t('project.messageKey.addTitle'),
        prompt:        t('project.messageKey.addPrompt'),
        placeHolder:   t('project.messageKey.addExample', 'Temperature', 'Forecast[5]'),
        validateInput: v => validateMessageKey(v, keys),
    });
    if (!entry) { return; }
    await manifest.update(pkg => writeMessageKeys(pkg, [...readMessageKeys(pkg), parseMessageKey(entry)]));
}

export async function renameMessageKeyCommand(manifest: ProjectManifest, item: MessageKeyItem): Promise<void> {
    const keys  = readMessageKeys(await manifest.read());
    const entry = await vscode.window.showInputBox({
        title:         t('project.messageKey.renameTitle', item.key.name),
        prompt:        t('project.messageKey.renamePrompt'),
        value:         messageKeyLabel(item.key),
        validateInput: v => validateMessageKey(v, keys, item.key.name),
    });
    if (!entry || entry === messageKeyLabel(item.key)) { return; }
    const renamed = parseMessageKey(entry);
    await manifest.update(pkg => writeMessageKeys(pkg, readMessageKeys(pkg).map(k =>
        k.name === item.key.name ? { ...renamed, ...(k.id !== undefined ? { id: k.id } : {}) } : k)));
}

export async function removeMessageKeyCommand(manifest: ProjectManifest, item: MessageKeyItem): Promise<void> {
    const before = readMessageKeys(await manifest.read());
    const index  = before.findIndex(k => k.name === item.key.name);
    if (index < 0) { return; }
    await manifest.update(pkg => writeMessageKeys(pkg, readMessageKeys(pkg).filter(k => k.name !== item.key.name)));

    const undo = await vscode.window.showInformationMessage(
        t('project.messageKey.removed', item.key.name), t('common.undo'),
    );
    if (undo) {
        await manifest.update(pkg => {
            const keys = readMessageKeys(pkg);
            keys.splice(Math.min(index, keys.length), 0, before[index]);
            writeMessageKeys(pkg, keys);
        });
    }
}

export async function copyMessageKeyCommand(item: MessageKeyItem): Promise<void> {
    await vscode.env.clipboard.writeText(`MESSAGE_KEY_${item.key.name}`);
    vscode.window.setStatusBarMessage(t('common.copied', `MESSAGE_KEY_${item.key.name}`), 2000);
}


export async function addResourceCommand(context: vscode.ExtensionContext, manifest: ProjectManifest): Promise<void> {
    const added = await pickAndAddResources(manifest);
    if (added.length) { ResourceManagerPanel.show(context, manifest, added[0]); }
}

export function openResourcesCommand(context: vscode.ExtensionContext, manifest: ProjectManifest, name?: string): void {
    ResourceManagerPanel.show(context, manifest, name);
}

export async function removeResourceCommand(manifest: ProjectManifest, item: ResourceItem): Promise<void> {
    await removeResource(manifest, item.resource.name);
}

export async function openResourceFileCommand(manifest: ProjectManifest, item: ResourceItem): Promise<void> {
    const resource = readResources(await manifest.read()).find(r => r.name === item.resource.name);
    if (!resource) { return; }
    const uri     = resourceUri(manifest, resource.file);
    const variant = item.resource.size === undefined ? item.resource.variants[0] : undefined;
    await vscode.commands.executeCommand('vscode.open', variant ? vscode.Uri.joinPath(uri, '..', variant) : uri);
}

export async function copyResourceIdCommand(item: ResourceItem): Promise<void> {
    await vscode.env.clipboard.writeText(`RESOURCE_ID_${item.resource.name}`);
    vscode.window.setStatusBarMessage(t('common.copied', `RESOURCE_ID_${item.resource.name}`), 2000);
}
