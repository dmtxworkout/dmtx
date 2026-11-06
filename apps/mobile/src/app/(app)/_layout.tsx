import { Stack } from 'expo-router';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Loading } from '../../components/ui';
import { EmailCode } from '../../components/email-code';
import { Onboarding } from '../../components/onboarding';
import { Paywall } from '../../components/paywall';
import { colors } from '../../theme';

export default function AppLayout() {
  // Gate all content behind an active entitlement. `/me` only needs a session,
  // so it still resolves (with active=false) once the trial lapses.
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });

  if (me.isLoading) {
    return (
      <View className="flex-1 bg-bg">
        <Loading boot />
      </View>
    );
  }
  if (me.data && !me.data.user.emailVerified) return <EmailCode email={me.data.user.email} />;
  if (me.data && !me.data.entitlement.active) {
    return <Paywall entitlement={me.data.entitlement} onRetry={() => void me.refetch()} />;
  }
  if (me.data && !me.data.profile.onboardingCompletedAt) return <Onboarding profile={me.data.profile} />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    />
  );
}
