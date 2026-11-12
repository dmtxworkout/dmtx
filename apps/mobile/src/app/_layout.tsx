import '../global.css';
import { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenOrientation from 'expo-screen-orientation';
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
import { initPendingLogs } from '../lib/pending-logs';
import { UnitsProvider } from '../lib/units-context';
import { useColors } from '../theme';

void SplashScreen.preventAutoHideAsync();
// The app stands upright; the class player unlocks rotation while it plays.
void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

/** Keep the user on the correct side of the auth boundary. */
function AuthGate() {
  const colors = useColors();
  const { data: session, isPending } = useSession();
  const segments = useSegments();
  const router = useRouter();

  // Safety net: never block on the session check. If it hasn't resolved shortly
  // after launch (e.g. the API is unreachable), proceed as logged-out.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 2500);
    return () => clearTimeout(t);
  }, []);

  // What was cached belongs to whoever just signed out.
  useEffect(() => {
    if (!isPending && !session) queryClient.clear();
  }, [session, isPending]);

  useEffect(() => {
    if (isPending && !ready) return;
    const group = segments[0];
    // Logged out → must be in (auth). Logged in → must be in (app). This also
    // routes the initial `index` route (which is in neither group).
    if (!session && group !== '(auth)') router.replace('/(auth)/intro');
    else if (session && group !== '(app)') router.replace('/(app)/(tabs)/inicio');
  }, [session, isPending, ready, segments, router]);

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
    // Sessions finished offline go to the API once it can be reached.
    initPendingLogs(queryClient);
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
