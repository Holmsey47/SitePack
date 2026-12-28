import { Button, Card, Muted } from '@/components/ui';
import { ADD_HOME_HINT, ADD_HOME_HINT_KEY, isStandaloneDisplay, shouldShowAddHomeHint } from '@/lib/pwaInstall';
import { textStyle } from '@/lib/theme';
import { Text } from '@/src/theme/text';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

function readDismissed(): boolean {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(ADD_HOME_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ADD_HOME_HINT_KEY, '1');
  } catch {
    // Private mode can refuse storage. The tip still hides for this visit.
  }
}

function webStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)').matches : false;
  return isStandaloneDisplay({ standalone: nav.standalone === true, displayModeStandalone: media });
}

/** Dismissible iPhone Safari tip. Home only — never the site drawings page. */
export function AddHomeHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    setVisible(
      shouldShowAddHomeHint({
        os: Platform.OS,
        userAgent: navigator.userAgent,
        standalone: webStandalone(),
        dismissed: readDismissed(),
      })
    );
  }, []);

  if (!visible) return null;

  return (
    <Card>
      <Text style={textStyle.bodyStrong}>Add SitePack to your Home Screen</Text>
      <Muted>{ADD_HOME_HINT}. Then open it from the icon to see drawings full screen.</Muted>
      <Button
        label="Got it"
        variant="secondary"
        minHeight={48}
        onPress={() => {
          writeDismissed();
          setVisible(false);
        }}
      />
    </Card>
  );
}
