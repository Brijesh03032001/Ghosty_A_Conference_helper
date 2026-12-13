// Native modules and the network client are replaced so unit tests run in Node.

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));
jest.mock('expo-crypto', () => ({ randomUUID: () => require('crypto').randomUUID() }));
jest.mock('./src/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }));
jest.mock('./src/lib/monitoring', () => ({
  breadcrumb: jest.fn(),
  reportError: jest.fn(),
  setMonitoringUser: jest.fn(),
  markAppReady: jest.fn(),
  showDiagnostics: false
}));
