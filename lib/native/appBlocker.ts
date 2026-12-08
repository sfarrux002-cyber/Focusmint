'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';

export interface AppBlockerStatus {
  usageStats: boolean;
  overlay: boolean;
  camera: boolean;
  notifications: boolean;
  allGranted: boolean;
  monitoring: boolean;
  availableMinutes: number;
  blockedApps: string[];
  openedSettings?: string | null;
  started?: boolean;
}

export interface NativeAppBlockerPlugin {
  requestPermissions(): Promise<AppBlockerStatus>;
  setBlockedApps(options: { packages: string[] }): Promise<AppBlockerStatus>;
  syncBalance(options: { minutes: number }): Promise<{ availableMinutes: number; monitoring: boolean }>;
  startMonitoring(): Promise<AppBlockerStatus>;
  stopMonitoring(): Promise<AppBlockerStatus>;
  getStatus(): Promise<AppBlockerStatus>;
}

const NativeAppBlocker = registerPlugin<NativeAppBlockerPlugin>('AppBlocker');

export const DEFAULT_BLOCKED_APPS = [
  { id: 'instagram', label: 'Instagram', packageName: 'com.instagram.android' },
  { id: 'youtube', label: 'YouTube', packageName: 'com.google.android.youtube' },
  { id: 'tiktok', label: 'TikTok', packageName: 'com.zhiliaoapp.musically' },
] as const;

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export const AppBlocker = {
  isAvailable: isAndroidNative,

  async requestPermissions(): Promise<AppBlockerStatus | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.requestPermissions();
  },

  async setBlockedApps(packages: string[]): Promise<AppBlockerStatus | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.setBlockedApps({ packages });
  },

  async syncBalance(minutes: number): Promise<{ availableMinutes: number; monitoring: boolean } | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.syncBalance({ minutes: Math.max(0, Math.floor(minutes)) });
  },

  async startMonitoring(): Promise<AppBlockerStatus | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.startMonitoring();
  },

  async stopMonitoring(): Promise<AppBlockerStatus | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.stopMonitoring();
  },

  async getStatus(): Promise<AppBlockerStatus | null> {
    if (!isAndroidNative()) return null;
    return NativeAppBlocker.getStatus();
  },
};
