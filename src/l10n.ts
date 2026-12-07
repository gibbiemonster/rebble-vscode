import * as l10n from '@vscode/l10n';
import english from '../l10n/bundle.l10n.json';

export type MessageKey = keyof typeof english;
export type MessageBundle = Record<string, string | { message: string; comment: string[] }>;

configureL10n();

export function configureL10n(translations?: MessageBundle): void {
    const merged: MessageBundle = { ...english, ...translations };
    l10n.config({
        contents: Object.fromEntries(Object.entries(merged).map(([key, value]) =>
            [key, typeof value === 'string' ? value : value.message])),
    });
}

export function t(key: MessageKey, ...args: (string | number | boolean)[]): string {
    return l10n.t(key, ...args);
}
