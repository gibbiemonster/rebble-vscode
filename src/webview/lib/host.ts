declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

export interface HostChannel<Outbound, Inbound> {
    post(msg: Outbound): void;
    onMessage(handler: (msg: Inbound) => void): void;
}

export function connectToHost<Outbound, Inbound>(): HostChannel<Outbound, Inbound> {
    const api = acquireVsCodeApi();
    return {
        post:      msg => api.postMessage(msg),
        onMessage: handler => window.addEventListener('message', e => handler(e.data as Inbound)),
    };
}
