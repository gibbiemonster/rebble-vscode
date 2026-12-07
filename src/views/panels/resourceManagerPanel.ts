import * as vscode from 'vscode';
import { readResources, validateResourceName, writeResources } from '../../services/manifestModel';
import { ProjectManifest } from '../../services/projectManifest';
import {
    pickAndAddResources, removeResource, replaceResourceFile, resourceUri, resourceViews,
} from '../../services/projectResources';
import { ProjectResource, ResourcesWebviewInbound, ResourcesWebviewOutbound } from '../../types';
import { BasePanel } from './basePanel';
import { resourceManagerBody } from './resourceManagerPanel.html';
import { renderWebview } from './webview';
import { t } from '../../l10n';

export class ResourceManagerPanel extends BasePanel<ResourcesWebviewInbound, ResourcesWebviewOutbound> {
    static readonly viewType = 'rebble.resources';
    private static _current: ResourceManagerPanel | undefined;

    private _select?: string;

    static close(): void {
        ResourceManagerPanel._current?.dispose();
    }

    static show(context: vscode.ExtensionContext, manifest: ProjectManifest, select?: string): void {
        const current = ResourceManagerPanel._current;
        if (current) {
            current.reveal();
            if (select) { current.post({ type: 'select', name: select }); }
            return;
        }
        ResourceManagerPanel._current = new ResourceManagerPanel(context.extensionUri, manifest, select);
    }

    private constructor(extensionUri: vscode.Uri, private readonly manifest: ProjectManifest, select?: string) {
        super(ResourceManagerPanel.viewType, t('resources.title'), vscode.ViewColumn.One, extensionUri, [manifest.root]);
        this._select = select;
        this.panel.iconPath = new vscode.ThemeIcon('file-media');
        this.panel.webview.html = renderWebview(this.panel.webview, extensionUri, {
            title:      t('resources.title'),
            script:     'resources',
            stylesheet: 'resources',
            body:       resourceManagerBody(),
            fonts:      true,
        });

        const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(manifest.resourcesDir, '**'));
        const reload  = () => void this._load();
        watcher.onDidCreate(reload);
        watcher.onDidDelete(reload);
        watcher.onDidChange(reload);
        this.track(watcher);
        this.track(manifest.onDidChange(reload));
        this.track({ dispose: () => { ResourceManagerPanel._current = undefined; } });
    }

    protected async onMessage(msg: ResourcesWebviewOutbound): Promise<void> {
        switch (msg.type) {
            case 'ready':  await this._load(); break;
            case 'add': {
                const [first] = await pickAndAddResources(this.manifest);
                if (first) { this._select = first; await this._load(); }
                break;
            }
            case 'update':      await this._update(msg.name, msg.resource); break;
            case 'remove':      await removeResource(this.manifest, msg.name); break;
            case 'replaceFile': await replaceResourceFile(this.manifest, msg.name); break;
            case 'reveal': {
                const resource = readResources(await this.manifest.read()).find(r => r.name === msg.name);
                if (resource) { await vscode.commands.executeCommand('vscode.open', resourceUri(this.manifest, resource.file)); }
                break;
            }
        }
    }

    private async _load(): Promise<void> {
        try {
            const resources = await resourceViews(this.manifest, this.panel.webview);
            this.post({ type: 'load', resources, select: this._select });
            this._select = undefined;
        } catch (err) {
            this.post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
        }
    }

    private async _update(name: string, resource: ProjectResource): Promise<void> {
        const existing = readResources(await this.manifest.read());
        const problem  = validateResourceName(resource.name, resource.type, existing, name);
        if (problem) {
            this.post({ type: 'error', field: 'name', message: problem });
            return;
        }

        await this.manifest.update(pkg => {
            let resources = readResources(pkg).map(r => r.name === name ? resource : r);
            if (resource.menuIcon) {
                resources = resources.map(r => r.name === resource.name ? r : { ...r, menuIcon: undefined });
            }
            writeResources(pkg, resources);
        });
        if (resource.name !== name) { this._select = resource.name; }
    }
}
