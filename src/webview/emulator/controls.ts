import { ButtonSpec, HARDWARE_BUTTONS } from '../../data/buttons';
import { EmulatorWebviewOutbound, HardwareButton } from '../../types/shared';
import { byId, Segment } from '../lib/dom';

type Post = (msg: EmulatorWebviewOutbound) => void;

export function setupDeviceControls(post: Post): void {
    const settingsBtn  = byId('settings-btn');
    const drawer       = byId('settings-drawer');
    const timeInput    = byId<HTMLInputElement>('ctl-time');
    const batteryInput = byId<HTMLInputElement>('ctl-battery');

    settingsBtn.addEventListener('click', () => {
        settingsBtn.classList.toggle('active', drawer.classList.toggle('open'));
    });

    const bluetooth = new Segment<'on' | 'off'>(byId('bt-segment'), value =>
        post({ type: 'setBluetooth', connected: value === 'on' })
    );

    byId('btn-set-time').addEventListener('click', () => {
        const iso = timeToIso(timeInput.value);
        if (iso) { post({ type: 'setTime', iso }); }
    });

    byId('btn-set-battery').addEventListener('click', () => {
        post({ type: 'setBattery', level: Number(batteryInput.value), charging: false });
    });

    byId('btn-send-all').addEventListener('click', () => {
        const battery = Number(batteryInput.value);
        post({
            type: 'sendToAll',
            iso: timeToIso(timeInput.value),
            ...(isNaN(battery) ? {} : { batteryLevel: battery, batteryCharging: false }),
            ...(bluetooth.value ? { bluetoothConnected: bluetooth.value === 'on' } : {}),
        });
    });
}

export function setupHardwareButtons(post: Post): void {
    const elements = new Map<HardwareButton, HTMLElement>();
    const byKey    = new Map<string, HardwareButton>();
    const pressed  = new Set<HardwareButton>();

    for (const [button, spec] of Object.entries(HARDWARE_BUTTONS) as [HardwareButton, ButtonSpec][]) {
        byKey.set(spec.key, button);
        const el = document.querySelector<HTMLElement>(`[data-button="${button}"]`);
        if (el) { elements.set(button, el); }
    }

    const press = (button: HardwareButton) => {
        if (pressed.has(button)) { return; }
        pressed.add(button);
        elements.get(button)?.classList.add('active');
        post({ type: 'button', button, action: 'push' });
    };
    const release = (button: HardwareButton) => {
        if (!pressed.delete(button)) { return; }
        elements.get(button)?.classList.remove('active');
        post({ type: 'button', button, action: 'release' });
    };

    for (const [button, el] of elements) {
        el.addEventListener('mousedown', () => {
            press(button);
            window.addEventListener('mouseup', () => release(button), { once: true });
        });
    }

    const keyButton = (e: KeyboardEvent) =>
        e.target instanceof HTMLInputElement ? undefined : byKey.get(e.key.toLowerCase());

    window.addEventListener('keydown', e => {
        const button = keyButton(e);
        if (button) { press(button); }
    });
    window.addEventListener('keyup', e => {
        const button = keyButton(e);
        if (button) { release(button); }
    });
}

function timeToIso(value: string): string | undefined {
    if (!value) { return undefined; }
    const [h, m] = value.split(':').map(Number);
    const date = new Date();
    date.setHours(h, m, 0, 0);
    return date.toISOString();
}
