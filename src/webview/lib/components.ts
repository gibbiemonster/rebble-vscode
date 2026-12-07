export class ChipGroup<T extends string = string> {
    private _selected: T[] = [];
    private readonly _chips: HTMLButtonElement[];

    constructor(root: HTMLElement, onChange?: (value: T[]) => void) {
        this._chips = [...root.querySelectorAll<HTMLButtonElement>('[data-value]')];
        for (const chip of this._chips) {
            chip.addEventListener('click', () => {
                const value = chip.dataset.value as T;
                this.value = this._selected.includes(value)
                    ? this._selected.filter(v => v !== value)
                    : [...this._selected, value];
                onChange?.(this.value);
            });
        }
    }

    get value(): T[] {
        return [...this._selected];
    }

    set value(values: T[]) {
        this._selected = [...values];
        for (const chip of this._chips) {
            const on = this._selected.includes(chip.dataset.value as T);
            chip.classList.toggle('active', on);
            chip.setAttribute('aria-pressed', String(on));
        }
    }
}
