import * as vscode from 'vscode';
import * as path from 'path';
import { messageKeyLabel, readMessageKeys } from '../services/manifestModel';
import { ActiveProject } from '../services/activeProject';
import { resourceViews } from '../services/projectResources';
import { MessageKey, ResourceView } from '../types';
import { t } from '../l10n';

type GroupKind = 'c' | 'js';

const C_EXTS  = new Set(['.c', '.h']);
const JS_EXTS = new Set(['.js', '.json', '.ts']);

export const GROUP_ROOTS: Record<GroupKind, string>  = { c: 'src/c',    js: 'src/pkjs' };

export class ProjectTreeView implements vscode.TreeDataProvider<ProjectTreeItem>, vscode.Disposable {
    private _onDidChangeTreeData = new vscode.EventEmitter<ProjectTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private _watchers: vscode.Disposable[] = [];
    private readonly _projectSub: vscode.Disposable;

    constructor(private readonly project: ActiveProject) {
        this._watchProject();
        this._projectSub = project.onDidChange(() => {
            this._watchProject();
            this._onDidChangeTreeData.fire();
        });
    }

    private _watchProject(): void {
        this._watchers.forEach(w => w.dispose());
        this._watchers = [];
        const { folder, manifest } = this.project;
        if (!folder || !manifest) { return; }

        const refresh = () => this._onDidChangeTreeData.fire();
        this._watchers.push(manifest.onDidChange(refresh));
        for (const rel of [...Object.values(GROUP_ROOTS), 'resources']) {
            const w = vscode.workspace.createFileSystemWatcher(
                new vscode.RelativePattern(folder, `${rel}/**`),
            );
            w.onDidCreate(refresh);
            w.onDidDelete(refresh);
            w.onDidChange(refresh);
            this._watchers.push(w);
        }
    }

    getTreeItem(element: ProjectTreeItem): vscode.TreeItem { return element; }

    async getChildren(element?: ProjectTreeItem): Promise<ProjectTreeItem[]> {
        const root     = this.project.folder?.uri;
        const manifest = this.project.manifest;
        if (!root || !manifest) {
            return [];
        }
        if (!element) {
            return this._rootItems(root);
        }
        if (element instanceof ProjectRootItem) {
            const [resources, keys] = await Promise.all([
                resourceViews(manifest).catch((): ResourceView[] => []),
                manifest.read().then(readMessageKeys, (): MessageKey[] => []),
            ]);
            return [
                new ProjectGroupItem('c',  root),
                new ProjectGroupItem('js', root),
                new ResourcesGroupItem(resources),
                new MessageKeysGroupItem(keys),
            ];
        }
        if (element instanceof ResourcesGroupItem) {
            return element.resources.map(r => new ResourceItem(r));
        }
        if (element instanceof MessageKeysGroupItem) {
            return element.keys.map(k => new MessageKeyItem(k));
        }
        if (element instanceof ProjectGroupItem) {
            return readDir(element.dirUri, element.kind);
        }
        if (element instanceof ProjectFolderItem) {
            return readDir(element.uri, element.kind);
        }
        return [];
    }

    private async _rootItems(root: vscode.Uri): Promise<ProjectTreeItem[]> {
        try {
            const pkgUri = vscode.Uri.joinPath(root, 'package.json');
            const raw    = await vscode.workspace.fs.readFile(pkgUri);
            const pkg    = JSON.parse(Buffer.from(raw).toString('utf8'));
            const name   = pkg.pebble?.displayName ?? pkg.name ?? t('project.title');
            const ver    = pkg.version ?? '';
            return [new ProjectRootItem(name, ver, root)];
        } catch {
            return [new ProjectRootItem(t('project.title'), '', root)];
        }
    }

    dispose(): void {
        this._projectSub.dispose();
        this._onDidChangeTreeData.dispose();
        this._watchers.forEach(w => w.dispose());
    }
}

async function readDir(
    dirUri: vscode.Uri,
    kind: GroupKind,
): Promise<(ProjectFolderItem | ProjectFileItem)[]> {
    const exts = kind === 'c' ? C_EXTS : JS_EXTS;

    let entries: [string, vscode.FileType][];
    try {
        entries = await vscode.workspace.fs.readDirectory(dirUri);
    } catch {
        return [];
    }

    const folders: ProjectFolderItem[] = [];
    const files:   ProjectFileItem[]   = [];

    for (const [name, type] of entries) {
        const child = vscode.Uri.joinPath(dirUri, name);
        if (type === vscode.FileType.Directory) {
            folders.push(new ProjectFolderItem(name, child, kind));
        } else if (type === vscode.FileType.File && exts.has(path.extname(name))) {
            files.push(new ProjectFileItem(name, child, kind));
        }
    }

    const byName = (a: vscode.TreeItem, b: vscode.TreeItem) =>
        (a.label as string).localeCompare(b.label as string);

    folders.sort(byName);
    files.sort(byName);
    return [...folders, ...files];
}

export class ProjectRootItem extends vscode.TreeItem {
    constructor(
        name: string,
        version: string,
        public readonly root: vscode.Uri,
    ) {
        super(name, vscode.TreeItemCollapsibleState.Expanded);
        this.description  = version;
        this.contextValue = 'projectRoot';
        this.iconPath     = new vscode.ThemeIcon('folder');
        this.tooltip      = t('project.tree.root.tooltip');
        this.command      = { command: 'rebble.project.openSettings', title: t('project.tree.root.open') };
    }
}

export class ProjectGroupItem extends vscode.TreeItem {
    readonly dirUri: vscode.Uri;

    constructor(public readonly kind: GroupKind, root: vscode.Uri) {
        super(kind === 'c' ? t('project.tree.cSource') : 'JavaScript', vscode.TreeItemCollapsibleState.Expanded);
        this.dirUri       = vscode.Uri.joinPath(root, GROUP_ROOTS[kind]);
        this.contextValue = `projectGroup.${kind}`;
        this.iconPath     = new vscode.ThemeIcon(kind === 'c' ? 'symbol-namespace' : 'symbol-module');
    }
}

export class ProjectFolderItem extends vscode.TreeItem {
    constructor(
        name: string,
        public readonly uri: vscode.Uri,
        public readonly kind: GroupKind,
    ) {
        super(name, vscode.TreeItemCollapsibleState.Collapsed);
        this.contextValue = `projectFolder.${kind}`;
        this.iconPath     = vscode.ThemeIcon.Folder;
        this.resourceUri  = uri;
    }
}

export class ProjectFileItem extends vscode.TreeItem {
    constructor(
        name: string,
        public readonly uri: vscode.Uri,
        public readonly kind: GroupKind,
    ) {
        super(name, vscode.TreeItemCollapsibleState.None);
        const ext         = path.extname(name).slice(1);
        this.contextValue = `projectFile.${ext}`;
        this.resourceUri  = uri;
        this.command      = { command: 'vscode.open', title: t('project.tree.openFile'), arguments: [uri] };
    }
}

const RESOURCE_ICONS: Record<string, string> = { font: 'text-size', raw: 'file-binary' };

export class ResourcesGroupItem extends vscode.TreeItem {
    constructor(public readonly resources: ResourceView[]) {
        super(t('resources.title'), resources.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        this.contextValue = 'projectResources';
        this.iconPath     = new vscode.ThemeIcon('file-media');
        this.description  = resources.length ? String(resources.length) : t('project.tree.resources.empty');
        this.command      = resources.length ? undefined : { command: 'rebble.project.addResource', title: t('project.tree.resources.add') };
    }
}

export class ResourceItem extends vscode.TreeItem {
    constructor(public readonly resource: ResourceView) {
        super(resource.name, vscode.TreeItemCollapsibleState.None);
        const platforms   = resource.targetPlatforms?.length ? ` (${resource.targetPlatforms.join(', ')})` : '';
        this.description  = resource.missing ? t('project.tree.resource.missing') : `${resource.type}${platforms}`;
        this.contextValue = 'resource';
        this.iconPath     = resource.missing
            ? new vscode.ThemeIcon('warning', new vscode.ThemeColor('problemsWarningIcon.foreground'))
            : new vscode.ThemeIcon(RESOURCE_ICONS[resource.type] ?? 'file-media');
        this.tooltip      = new vscode.MarkdownString(
            `**RESOURCE_ID_${resource.name}**\n\nresources/${resource.file}`
            + (resource.variants.length ? '\n\n' + t('project.tree.resource.variants', resource.variants.join(', ')) : '')
            + (resource.missing ? '\n\n$(warning) ' + t('project.tree.resource.missingTooltip') : ''),
            true,
        );
        this.command      = { command: 'rebble.project.openResources', title: t('project.tree.resource.show'), arguments: [resource.name] };
    }
}

export class MessageKeysGroupItem extends vscode.TreeItem {
    constructor(public readonly keys: MessageKey[]) {
        super(t('project.tree.messageKeys.label'), keys.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        this.contextValue = 'projectMessageKeys';
        this.iconPath     = new vscode.ThemeIcon('symbol-key');
        this.description  = keys.length ? String(keys.length) : t('project.tree.messageKeys.empty');
        this.tooltip      = t('project.tree.messageKeys.tooltip');
        this.command      = keys.length ? undefined : { command: 'rebble.project.addMessageKey', title: t('project.tree.messageKeys.add') };
    }
}

export class MessageKeyItem extends vscode.TreeItem {
    constructor(public readonly key: MessageKey) {
        super(messageKeyLabel(key), vscode.TreeItemCollapsibleState.None);
        this.description  = key.id !== undefined ? String(key.id) : undefined;
        this.contextValue = 'messageKey';
        this.iconPath     = new vscode.ThemeIcon('symbol-constant');
        this.tooltip      = new vscode.MarkdownString(
            `C: \`MESSAGE_KEY_${key.name}\`\n\nJavaScript: \`require('message_keys').${key.name}\``
            + (key.length ? '\n\n' + t('project.tree.messageKey.array', key.length, `\`MESSAGE_KEY_${key.name} + i\``) : ''),
        );
    }
}

export type ProjectTreeItem =
    | ProjectRootItem
    | ProjectGroupItem
    | ProjectFolderItem
    | ProjectFileItem
    | ResourcesGroupItem
    | ResourceItem
    | MessageKeysGroupItem
    | MessageKeyItem;
