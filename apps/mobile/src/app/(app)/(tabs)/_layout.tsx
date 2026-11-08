import { Tabs } from 'expo-router';
import { CalendarIcon, HomeIcon, ProfileIcon, SearchIcon } from '../../../components/icons';
import { colors } from '../../../theme';

const TABS = [
  { name: 'inicio', label: 'Inicio', Icon: HomeIcon },
  { name: 'explorar', label: 'Explorar', Icon: SearchIcon },
  { name: 'calendario', label: 'Calendario', Icon: CalendarIcon },
  { name: 'perfil', label: 'Perfil', Icon: ProfileIcon },
] as const;

export default function TabsLayout() {
  return (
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
        tabBarLabelStyle: { fontFamily: 'Archivo_600SemiBold', fontSize: 10 },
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
  );
}
