import { NavigatorScreenParams, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

export type TabParamList = {
  Capture: undefined;
  Events: undefined;
  FollowUp: undefined;
  Wand: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  // Shown depending on the session (see RootNavigator).
  SignIn: undefined;
  Onboarding: undefined;
  Loading: undefined;
  LoadError: undefined;
  // The signed-in app.
  Main: NavigatorScreenParams<TabParamList> | undefined;
  EventDetail: { eventId: string };
  /** `attached`: a new capture was just added to this existing contact. */
  ContactDetail: { contactId: string; attached?: boolean };
  Draft: { contactId: string };
  QR: undefined;
  ScanQR: undefined;
};

/** Navigation from any screen; tab screens bubble these up to the root stack. */
export function useAppNavigation() {
  return useNavigation<NativeStackNavigationProp<RootStackParamList>>();
}

export function useAppRoute<Name extends keyof RootStackParamList>() {
  return useRoute<RouteProp<RootStackParamList, Name>>();
}
