export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) { throw new Error(`Element #${id} not found`); }
    return el as T;
}

export function bodyData(key: string): string {
    const value = document.body.dataset[key];
    if (value === undefined) { throw new Error(`Missing data-${key} on <body>`); }
    return value;
}

export class Segment<T extends string> {
    private _value: T | undefined;
    private readonly _buttons: HTMLButtonElement[];

    constructor(root: HTMLElement, onSelect?: (value: T) => void) {
        this._buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-value]')];
        for (const btn of this._buttons) {
            btn.addEventListener('click', () => {
                this.value = btn.dataset.value as T;
                onSelect?.(this.value);
            });
        }
    }

    get value(): T | undefined {
        return this._value;
    }

    set value(value: T | undefined) {
        this._value = value;
        for (const btn of this._buttons) {
            btn.classList.toggle('active', btn.dataset.value === value);
            btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
        }
    }
}
