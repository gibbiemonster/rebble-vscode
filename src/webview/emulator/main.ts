import '../lib/l10n';
import { EmulatorWebviewInbound, EmulatorWebviewOutbound, Platform } from '../../types/shared';
import { bodyData, byId } from '../lib/dom';
import { connectToHost } from '../lib/host';
import { setupBezel } from './bezel';
import { setupDeviceControls, setupHardwareButtons } from './controls';
import { EmulatorScreen } from './screen';

const host = connectToHost<EmulatorWebviewOutbound, EmulatorWebviewInbound>();

const platform = bodyData('platform') as Platform;
const canvas   = byId<HTMLCanvasElement>('screen-canvas');

setupBezel(platform, bodyData('framesUri'), {
    select:   byId<HTMLSelectElement>('frame-select'),
    wrap:     byId('watch-wrap'),
    img:      byId<HTMLImageElement>('frame-img'),
    overlays: [canvas, byId('screen-status')],
});

const screen = new EmulatorScreen(
    {
        canvas,
        statusText:   byId('status-text'),
        reconnectBtn: byId<HTMLButtonElement>('btn-reconnect'),
    },
    () => host.post({ type: 'reconnect' }),
);

setupDeviceControls(host.post);
setupHardwareButtons(host.post);

host.onMessage(msg => {
    switch (msg.type) {
        case 'state':   screen.setState(msg.info.state); break;
        case 'vncPort': screen.connect(msg.port); break;
    }
});

host.post({ type: 'ready' });
