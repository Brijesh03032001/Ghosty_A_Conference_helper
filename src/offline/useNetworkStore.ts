/**
 * Network state from NetInfo, plus a "simulate offline" switch for testing.
 *
 * The switch (Profile → Developer, shown in development and diagnostics
 * builds) cuts Ghosty off the network: every request the Supabase client
 * makes (database, sign-in, AI functions) fails with the same error a dropped
 * connection gives, and the queue holds captures until the switch is turned
 * off. End-to-end tests use it to cut the network in the middle of a capture,
 * since a simulator's network can't be switched off on its own.
 */

import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { create } from 'zustand';

interface NetworkState {
  /** What NetInfo reports. */
  connected: boolean;
  simulateOffline: boolean;
  setSimulateOffline: (value: boolean) => void;
}

export const useNetworkStore = create<NetworkState>()((set) => ({
  connected: true,
  simulateOffline: false,
  setSimulateOffline: (value) => set({ simulateOffline: value })
}));

function isReachable(state: NetInfoState) {
  // isInternetReachable is null while unknown; only treat an explicit false as offline.
  return Boolean(state.isConnected) && state.isInternetReachable !== false;
}

let started = false;

/** Start listening to NetInfo once; returns nothing because the listener lives for the app's lifetime. */
export function startNetworkMonitor() {
  if (started) return;
  started = true;
  NetInfo.fetch().then((state) => useNetworkStore.setState({ connected: isReachable(state) }));
  NetInfo.addEventListener((state) => useNetworkStore.setState({ connected: isReachable(state) }));
}

export function isOnline() {
  const { connected, simulateOffline } = useNetworkStore.getState();
  return connected && !simulateOffline;
}

/** fetch that fails like a dropped connection while "simulate offline" is on. */
export const guardedFetch: typeof fetch = (input, init) => {
  if (useNetworkStore.getState().simulateOffline) {
    return Promise.reject(new TypeError('Network request failed'));
  }
  return fetch(input, init);
};

export function useIsOnline() {
  return useNetworkStore((state) => state.connected && !state.simulateOffline);
}
