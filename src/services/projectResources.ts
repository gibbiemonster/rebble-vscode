import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectResource, ResourceView } from '../types';
import { inferResource, readResources, stripPlatformTags, writeResources } from './manifestModel';
import { ProjectManifest } from './projectManifest';
import { t } from '../l10n';

const FOLDER_BY_TYPE: Record<string, string> = { bitmap: 'images', font: 'fonts', raw: 'data' };

export function resourceUri(manifest: ProjectManifest, file: string): vscode.Uri {
    return vscode.Uri.joinPath(manifest.resourcesDir, ...file.split('/'));
}

export async function resourceViews(manifest: ProjectManifest, webview?: vscode.Webview): Promise<ResourceView[]> {
    const resources = readResources(await manifest.read());
    return Promise.all(resources.map(r => describe(manifest, r, webview)));
}

async function describe(manifest: ProjectManifest, r: ProjectResource, webview?: vscode.Webview): Promise<ResourceView> {
    const uri      = resourceUri(manifest, r.file);
    const variants = await findVariants(uri);
    const stat     = await vscode.workspace.fs.stat(uri).then(s => s, () => undefined);
    const shown    = stat ? uri : variants.length ? vscode.Uri.joinPath(uri, '..', variants[0]) : undefined;
    return {
        ...r,
        variants,
        missing:    !stat && variants.length === 0,
        size:       stat?.size,
        previewUri: shown && webview ? webview.asWebviewUri(shown).toString() : undefined,
    };
}

async function findVariants(uri: vscode.Uri): Promise<string[]> {
    const name = path.posix.basename(uri.path);
    const ext  = path.posix.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(uri, '..'))
        .then(e => e, (): [string, vscode.FileType][] => []);
    return entries
        .map(([n]) => n)
        .filter(n => n !== name && n.startsWith(`${stem}~`) && n.endsWith(ext))
        .sort();
}

export async function pickAndAddResources(manifest: ProjectManifest): Promise<string[]> {
    const uris = await vscode.window.showOpenDialog({
        canSelectMany: true,
        openLabel:     t('resources.addDialog.openLabel'),
        title:         t('resources.add'),
        defaultUri:    manifest.resourcesDir,
        filters: {
            [t('resources.addDialog.filterResources')]: ['png', 'pbi', 'gif', 'ttf', 'otf', 'pdc', 'bin', 'json', 'txt', 'dat'],
            [t('resources.addDialog.filterAll')]:              ['*'],
        },
    });
    return uris?.length ? addResourceFiles(manifest, uris) : [];
}

export async function addResourceFiles(manifest: ProjectManifest, uris: vscode.Uri[]): Promise<string[]> {
    const existing = readResources(await manifest.read());
    const added: ProjectResource[] = [];

    for (const uri of uris) {
        const rel = await placeInResources(manifest, uri);
        const { file } = stripPlatformTags(rel);
        if ([...existing, ...added].some(r => r.file === file)) { continue; }
        added.push(inferResource(file, [...existing, ...added]));
    }

    if (added.length) {
        await manifest.update(pkg => writeResources(pkg, [...readResources(pkg), ...added]));
    }
    return added.map(r => r.name);
}

async function placeInResources(manifest: ProjectManifest, source: vscode.Uri): Promise<string> {
    const root = manifest.resourcesDir.path + '/';
    if (source.path.startsWith(root)) { return source.path.slice(root.length); }

    const name   = path.posix.basename(source.path);
    const folder = FOLDER_BY_TYPE[inferResource(name, []).type];
    let target   = vscode.Uri.joinPath(manifest.resourcesDir, folder, name);
    for (let n = 2; await exists(target); n++) {
        const ext  = path.posix.extname(name);
        const [stem, ...tags] = name.slice(0, name.length - ext.length).split('~');
        target = vscode.Uri.joinPath(manifest.resourcesDir, folder, [`${stem}_${n}`, ...tags].join('~') + ext);
    }
    await vscode.workspace.fs.copy(source, target);
    return target.path.slice(root.length);
}

export async function replaceResourceFile(manifest: ProjectManifest, name: string): Promise<void> {
    const [uri] = await vscode.window.showOpenDialog({
        openLabel: t('resources.replaceDialog.openLabel'),
        title:     t('resources.replaceDialog.title', name),
    }) ?? [];
    if (!uri) { return; }
    const rel = stripPlatformTags(await placeInResources(manifest, uri)).file;
    await manifest.update(pkg => writeResources(pkg, readResources(pkg).map(r => r.name === name ? { ...r, file: rel } : r)));
}

export async function removeResource(manifest: ProjectManifest, name: string): Promise<boolean> {
    const resource = readResources(await manifest.read()).find(r => r.name === name);
    if (!resource) { return false; }

    const removeAndDelete = t('resources.remove.deleteFile');
    const choice = await vscode.window.showWarningMessage(
        t('resources.remove.message', name),
        { modal: true, detail: t('resources.remove.detail', `resources/${resource.file}`) },
        t('resources.remove.keepFile'),
        removeAndDelete,
    );
    if (!choice) { return false; }

    await manifest.update(pkg => writeResources(pkg, readResources(pkg).filter(r => r.name !== name)));
    if (choice === removeAndDelete) {
        const uri = resourceUri(manifest, resource.file);
        const files = [uri, ...(await findVariants(uri)).map(v => vscode.Uri.joinPath(uri, '..', v))];
        for (const f of files) { await vscode.workspace.fs.delete(f, { useTrash: true }).then(undefined, () => undefined); }
    }
    return true;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
    return vscode.workspace.fs.stat(uri).then(() => true, () => false);
}
