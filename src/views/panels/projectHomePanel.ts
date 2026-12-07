import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { applySettings, readMessageKeys, toProjectSettings, validateSettings } from '../../services/manifestModel';
import { ProjectManifest } from '../../services/projectManifest';
import { resourceViews } from '../../services/projectResources';
import { ProjectSettings, ProjectWebviewInbound, ProjectWebviewOutbound } from '../../types';
import { BasePanel } from './basePanel';
import { projectHomeBody } from './projectHomePanel.html';
import { renderWebview } from './webview';
import { t } from '../../l10n';

function heroIconUris(webview: vscode.Webview, extensionUri: vscode.Uri): string[] {
    const dir = path.join(extensionUri.fsPath, 'media', 'icons');
    try {
        return fs.readdirSync(dir)
            .filter(name => name.endsWith('.svg'))
            .map(name => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'icons', name)).toString());
    } catch {
        return [];
    }
}

export class ProjectHomePanel extends BasePanel<ProjectWebviewInbound, ProjectWebviewOutbound> {
    static readonly viewType = 'rebble.projectHome';
    private static _current: ProjectHomePanel | undefined;

    static close(): void {
        ProjectHomePanel._current?.dispose();
    }

    static show(context: vscode.ExtensionContext, manifest: ProjectManifest): void {
        if (ProjectHomePanel._current) {
            ProjectHomePanel._current.reveal();
            return;
        }
        ProjectHomePanel._current = new ProjectHomePanel(context.extensionUri, manifest);
    }

    private constructor(extensionUri: vscode.Uri, private readonly manifest: ProjectManifest) {
        super(ProjectHomePanel.viewType, t('project.title'), vscode.ViewColumn.One, extensionUri, [manifest.root]);
        const webview = this.panel.webview;
        this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'resources', 'pony.svg');
        webview.html = renderWebview(webview, extensionUri, {
            title:      t('project.title'),
            script:     'project',
            stylesheet: 'project',
            body:       projectHomeBody(heroIconUris(webview, extensionUri)),
            data:       {
                framesUri: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'frames')).toString(),
                rocketUri: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'icons', '80px_Rocket.svg')).toString(),
            },
        });

        const resourcesWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(manifest.resourcesDir, '**'));
        const reload = () => void this._load();
        resourcesWatcher.onDidCreate(reload);
        resourcesWatcher.onDidDelete(reload);
        this.track(resourcesWatcher);
        this.track(manifest.onDidChange(reload));
        this.track({ dispose: () => { ProjectHomePanel._current = undefined; } });
    }

    protected async onMessage(msg: ProjectWebviewOutbound): Promise<void> {
        switch (msg.type) {
            case 'ready':   await this._load(); break;
            case 'update':  await this._update(msg.patch); break;
            case 'copy':
                await vscode.env.clipboard.writeText(msg.text);
                vscode.window.setStatusBarMessage(t('common.copied', msg.text), 2000);
                break;
            case 'command': await this._command(msg.command); break;
            case 'openResource': await vscode.commands.executeCommand('rebble.project.openResources', msg.name); break;
        }
    }

    private async _load(): Promise<void> {
        try {
            const pkg = await this.manifest.read();
            const settings = toProjectSettings(pkg);
            this.panel.title = settings.displayName || t('project.title');
            this.post({
                type: 'load',
                project: {
                    settings,
                    resources:   await resourceViews(this.manifest, this.panel.webview),
                    messageKeys: readMessageKeys(pkg),
                },
            });
        } catch (err) {
            this.post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
        }
    }

    private async _update(patch: Partial<ProjectSettings>): Promise<void> {
        const invalid = validateSettings(patch);
        if (invalid) {
            this.post({ type: 'error', ...invalid });
            return;
        }
        try {
            await this.manifest.update(pkg => applySettings(pkg, patch));
            this.post({ type: 'saved' });
        } catch (err) {
            this.post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
        }
    }

    private async _command(command: Extract<ProjectWebviewOutbound, { type: 'command' }>['command']): Promise<void> {
        switch (command) {
            case 'run':             await vscode.commands.executeCommand('rebble.run'); break;
            case 'debug':           await vscode.commands.executeCommand('rebble.debug'); break;
            case 'openPackageJson': await vscode.window.showTextDocument(this.manifest.uri); break;
            case 'openResources':   await vscode.commands.executeCommand('rebble.project.openResources'); break;
            case 'addResources':    await vscode.commands.executeCommand('rebble.project.addResource'); break;
            case 'addMessageKey':   await vscode.commands.executeCommand('rebble.project.addMessageKey'); break;
            case 'build': {
                const build = (await vscode.tasks.fetchTasks({ type: 'rebble' })).find(task => task.name === 'build');
                if (build) { await vscode.tasks.executeTask(build); }
                break;
            }
        }
    }
}
