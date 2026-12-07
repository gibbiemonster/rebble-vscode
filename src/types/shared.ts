export type Platform = 'aplite' | 'basalt' | 'chalk' | 'diorite' | 'emery' | 'gabbro';

export type BuildPlatform = Platform | 'flint';

export type EmulatorState = 'stopped' | 'starting' | 'running' | 'stopping';

export interface EmulatorInfo {
    platform: Platform;
    state: EmulatorState;
    pid?: number;
    gdbPort?: number;
    vncWsPort?: number;
}

export type HardwareButton = 'up' | 'down' | 'select' | 'back';
export type ButtonAction = 'click' | 'push' | 'release';

export type EmulatorWebviewInbound =
    | { type: 'vncPort'; port: number }
    | { type: 'state'; info: EmulatorInfo };

export type EmulatorWebviewOutbound =
    | { type: 'button'; button: HardwareButton; action: ButtonAction }
    | { type: 'setTime'; iso: string }
    | { type: 'setBattery'; level: number; charging: boolean }
    | { type: 'setBluetooth'; connected: boolean }
    | { type: 'sendToAll'; iso?: string; batteryLevel?: number; batteryCharging?: boolean; bluetoothConnected?: boolean }
    | { type: 'ready' }
    | { type: 'reconnect' };

export type AppKind = 'watchapp' | 'watchface';
export type AppVisibility = 'visible' | 'hidden' | 'communication';
export type Capability = 'configurable' | 'location' | 'health';

export interface ProjectSettings {
    displayName: string;
    name: string;
    author: string;
    version: string;
    sdkVersion: string;
    uuid: string;
    projectType: string;
    appKind: AppKind;
    visibility: AppVisibility;
    enableMultiJS: boolean;
    targetPlatforms: BuildPlatform[];
    capabilities: Capability[];
}

export type ProjectTextField = 'displayName' | 'name' | 'author' | 'version';

export type ResourceType = 'bitmap' | 'font' | 'raw' | 'png' | 'pbi' | 'pbi8' | 'png-trans';

export interface ProjectResource {
    type: ResourceType;
    name: string;
    file: string;
    targetPlatforms?: BuildPlatform[];
    menuIcon?: boolean;
    memoryFormat?: string;
    storageFormat?: string;
    spaceOptimization?: string;
    characterRegex?: string;
}

export interface ResourceView extends ProjectResource {
    previewUri?: string;
    variants: string[];
    missing: boolean;
    size?: number;
}

export interface MessageKey {
    name: string;
    id?: number;
    length?: number;
}

export interface ProjectSnapshot {
    settings: ProjectSettings;
    resources: ResourceView[];
    messageKeys: MessageKey[];
}

export type ProjectWebviewInbound =
    | { type: 'load'; project: ProjectSnapshot }
    | { type: 'saved' }
    | { type: 'error'; field?: string; message: string };

export type ProjectWebviewOutbound =
    | { type: 'ready' }
    | { type: 'update'; patch: Partial<ProjectSettings> }
    | { type: 'command'; command: 'run' | 'debug' | 'build' | 'openPackageJson' | 'openResources' | 'addResources' | 'addMessageKey' }
    | { type: 'openResource'; name: string }
    | { type: 'copy'; text: string };

export type ResourcesWebviewInbound =
    | { type: 'load'; resources: ResourceView[]; select?: string }
    | { type: 'select'; name: string }
    | { type: 'error'; field?: 'name'; message: string };

export type ResourcesWebviewOutbound =
    | { type: 'ready' }
    | { type: 'add' }
    | { type: 'update'; name: string; resource: ProjectResource }
    | { type: 'remove'; name: string }
    | { type: 'reveal'; name: string }
    | { type: 'replaceFile'; name: string };
