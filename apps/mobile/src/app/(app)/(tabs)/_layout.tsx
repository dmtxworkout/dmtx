import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SubscribePill } from '../../../components/subscribe';
import { CalendarIcon, HomeIcon, ProfileIcon, SearchIcon } from '../../../components/icons';
import { useTextFace } from '../../../lib/brand';
import { useColors } from '../../../theme';

const TABS = [
  { name: 'inicio', label: 'Inicio', Icon: HomeIcon },
  { name: 'explorar', label: 'Explorar', Icon: SearchIcon },
  { name: 'calendario', label: 'Calendario', Icon: CalendarIcon },
  { name: 'perfil', label: 'Perfil', Icon: ProfileIcon },
] as const;

export default function TabsLayout() {
  const colors = useColors();
  const labelFace = useTextFace(600);
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1">
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.ink,
          tabBarInactiveTintColor: colors.ink4,
          tabBarStyle: {
            backgroundColor: colors.bg,
            borderTopColor: colors.line2,
            borderTopWidth: 1,
          },
          tabBarLabelStyle: { fontFamily: labelFace, fontSize: 10 },
          sceneStyle: { backgroundColor: colors.bg },
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{
              title: t.label,
              tabBarIcon: ({ color }) => <t.Icon color={color} />,
            }}
          />
        ))}
      </Tabs>
      {/* Above the tab bar (49 points tall plus the home indicator's inset). */}
      <SubscribePill bottom={insets.bottom + 49 + 12} />
    </View>
  );
}
