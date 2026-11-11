import { Stack } from 'expo-router';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Loading } from '../../components/ui';
import { EmailCode } from '../../components/email-code';
import { Onboarding } from '../../components/onboarding';
import { useColors } from '../../theme';

export default function AppLayout() {
  const colors = useColors();
  // `/me` only needs a session, so it still resolves (with active=false) once
  // the trial lapses: the catalog stays open and what needs a subscription
  // opens the subscription screen (`suscripcion`).
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });

  if (me.isLoading) {
    return (
      <View className="flex-1 bg-bg">
        <Loading boot />
      </View>
    );
  }
  if (me.data && !me.data.user.emailVerified) return <EmailCode email={me.data.user.email} />;
  if (me.data && !me.data.profile.onboardingCompletedAt) return <Onboarding profile={me.data.profile} />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="suscripcion" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
