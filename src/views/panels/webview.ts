import { randomBytes } from 'crypto';
import * as vscode from 'vscode';

export interface WebviewPage {
    title: string;
    script: string;
    stylesheet: string;
    body: string;
    data?: Record<string, string>;
    connectSrc?: string[];
    fonts?: boolean;
}

export function renderWebview(webview: vscode.Webview, extensionUri: vscode.Uri, page: WebviewPage): string {
    const nonce = randomBytes(16).toString('hex');
    const asset = (...segments: string[]) =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...segments)).toString();

    const csp = [
        `default-src 'none'`,
        `script-src 'nonce-${nonce}'`,
        `style-src ${webview.cspSource}`,
        `img-src ${webview.cspSource}`,
        ...(page.fonts ? [`font-src ${webview.cspSource}`] : []),
        ...(page.connectSrc?.length ? [`connect-src ${page.connectSrc.join(' ')}`] : []),
    ].join('; ');

    const stylesheets = ['base', page.stylesheet]
        .map(name => `<link rel="stylesheet" href="${asset('media', 'styles', `${name}.css`)}">`)
        .join('\n    ');

    const data = { ...page.data, ...(vscode.l10n.bundle ? { l10n: JSON.stringify(vscode.l10n.bundle) } : {}) };
    const dataAttrs = Object.entries(data)
        .map(([key, value]) => ` data-${toKebabCase(key)}="${escapeHtml(value)}"`)
        .join('');

    return `<!DOCTYPE html>
<html lang="${escapeHtml(vscode.env.language)}">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(page.title)}</title>
    ${stylesheets}
</head>
<body${dataAttrs}>
${page.body}
    <script nonce="${nonce}" src="${asset('dist', 'webview', `${page.script}.js`)}"></script>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function toKebabCase(key: string): string {
    return key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
}
