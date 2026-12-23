import '../global.css';
import { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SecureStore from 'expo-secure-store';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/archivo';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
} from '@expo-google-fonts/ibm-plex-mono';
import { useSession } from '../lib/auth';
import { initDownloads } from '../lib/downloads';
import { clearMe, initMeSync } from '../lib/me';
import { clearSoloPrograms } from '../lib/solo-programs';
import { initPendingLogs } from '../lib/pending-logs';
import { UnitsProvider } from '../lib/units-context';
import { useColors } from '../theme';

void SplashScreen.preventAutoHideAsync();
// The app stands upright; the class player unlocks rotation while it plays.
void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

// Whether the last session check found a member signed in, kept on the device
// so the app opens without network (downloads, the kept programs) instead of
// bouncing to the intro.
const SIGNED_IN_KEY = 'dmtx.signedIn';

/**
 * Keep the user on the correct side of the auth boundary. The session comes
 * from the API; when it cannot be reached (an error, or no answer shortly after
 * launch) the last known state decides, so a signed-in member gets in offline.
 */
function AuthGate() {
  const colors = useColors();
  const { data: session, isPending, error } = useSession();
  const segments = useSegments();
  const router = useRouter();

  // Safety net: never block on the session check beyond a moment after launch.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 2500);
    return () => clearTimeout(t);
  }, []);
  // The last known state: null until read.
  const [remembered, setRemembered] = useState<boolean | null>(null);
  useEffect(() => {
    SecureStore.getItemAsync(SIGNED_IN_KEY)
      .then((v) => setRemembered(v === '1'))
      .catch(() => setRemembered(false));
  }, []);
  // A real answer from the API updates it; a network failure leaves it be.
  useEffect(() => {
    if (session) void SecureStore.setItemAsync(SIGNED_IN_KEY, '1').catch(() => undefined);
    else if (!isPending && !error) void SecureStore.deleteItemAsync(SIGNED_IN_KEY).catch(() => undefined);
  }, [session, isPending, error]);

  // The API could not say: an error, or still nothing a moment after launch.
  const unreachable = !!error || (isPending && ready);
  const signedIn = !!session || (unreachable && remembered === true);
  const settled = (!isPending || ready) && remembered !== null;

  // What was cached belongs to whoever just signed out (a network failure is not a sign-out).
  useEffect(() => {
    if (!isPending && !session && !error) {
      queryClient.clear();
      clearMe();
      clearSoloPrograms();
    }
  }, [session, isPending, error]);

  useEffect(() => {
    if (!settled) return;
    const group = segments[0];
    // Logged out → must be in (auth). Logged in → must be in (app). This also
    // routes the initial `index` route (which is in neither group).
    if (!signedIn && group !== '(auth)') router.replace('/(auth)/intro');
    else if (signedIn && group !== '(app)') router.replace('/(app)/(tabs)/inicio');
  }, [signedIn, settled, segments, router]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    />
  );
}

export default function RootLayout() {
  const colors = useColors();
  const [fontsLoaded] = useFonts({
    Archivo_400Regular,
    Archivo_500Medium,
    Archivo_600SemiBold,
    Archivo_700Bold,
    Archivo_800ExtraBold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
  });

  useEffect(() => {
    if (fontsLoaded) void SplashScreen.hideAsync();
  }, [fontsLoaded]);
  // Downloads left queued or running when the app last closed pick up again.
  useEffect(() => {
    void initDownloads();
    // Sessions finished and profile changes made offline go to the API once it can be reached.
    initPendingLogs(queryClient);
    initMeSync(queryClient);
  }, []);

  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <UnitsProvider>
            <AuthGate />
          </UnitsProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
      <StatusBar style="auto" />
    </GestureHandlerRootView>
  );
}
