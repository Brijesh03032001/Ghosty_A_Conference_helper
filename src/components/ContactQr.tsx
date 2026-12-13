// A real, scannable QR code of the user's contact card. It uses the MECARD
// format, which the iPhone and Android cameras read as "Add contact".

import QRCode from 'react-native-qrcode-svg';

import { buildMecard } from '../services/qr';
import { colors } from '../theme/colors';
import { UserProfile } from '../types';

export function ContactQr({ profile, size = 200 }: { profile: UserProfile; size?: number }) {
  return (
    <QRCode
      value={buildMecard(profile)}
      size={size}
      color={colors.black}
      backgroundColor="#FFFFFF"
      quietZone={12}
      ecl="M"
    />
  );
}
