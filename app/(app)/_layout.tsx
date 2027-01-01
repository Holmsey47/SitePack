import { ShellBackButton } from '@/components/shell-back';
import { theme } from '@/lib/theme';
import { navigationTitleStyle, useCustomFonts } from '@/src/theme/text';
import { Stack } from 'expo-router';

export default function AppLayout() {
  const customFonts = useCustomFonts();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.bg },
        headerTintColor: theme.text,
        headerTitleStyle: navigationTitleStyle(customFonts),
        headerShadowVisible: false,
        contentStyle: { backgroundColor: theme.bg },
        headerLeft: ({ tintColor, canGoBack }) => <ShellBackButton tintColor={tintColor} canGoBack={canGoBack} />,
      }}>
      <Stack.Screen name="home" options={{ headerShown: false }} />
      <Stack.Screen name="create-site" options={{ title: 'Create site' }} />
      <Stack.Screen
        name="sites/index"
        options={{ title: 'Sites', headerShown: false, headerBackVisible: false, headerLeft: () => null }}
      />
      <Stack.Screen name="sites/[siteId]/index" options={{ title: 'Site' }} />
      <Stack.Screen name="sites/[siteId]/drawings" options={{ title: 'Drawings' }} />
      <Stack.Screen name="sites/[siteId]/people" options={{ title: 'People' }} />
      <Stack.Screen name="sites/[siteId]/documents/index" options={{ title: 'Induction & RAMS' }} />
      <Stack.Screen name="sites/[siteId]/documents/new" options={{ title: 'Upload document' }} />
      <Stack.Screen name="sites/[siteId]/documents/[documentId]" options={{ title: 'Document' }} />
      <Stack.Screen name="to-sign" options={{ title: 'Documents to sign' }} />
      <Stack.Screen name="pdf" options={{ title: 'PDF' }} />
      <Stack.Screen name="sites/[siteId]/requests" options={{ title: 'Requests' }} />
      <Stack.Screen name="sites/[siteId]/folder/[folder]" options={{ title: 'Folder' }} />
      <Stack.Screen name="sites/[siteId]/variations/index" options={{ title: 'Variations' }} />
      <Stack.Screen name="sites/[siteId]/variations/new" options={{ title: 'New variation' }} />
      <Stack.Screen name="sites/[siteId]/variations/[variationId]" options={{ title: 'Variation' }} />
      <Stack.Screen name="sites/[siteId]/snags/index" options={{ title: 'Snags' }} />
      <Stack.Screen name="sites/[siteId]/snags/new" options={{ title: 'Raise a snag' }} />
      <Stack.Screen name="sites/[siteId]/snags/sign" options={{ title: 'Sign off snags put right' }} />
      <Stack.Screen name="sites/[siteId]/snags/[snagId]" options={{ title: 'Snag' }} />
      <Stack.Screen name="sites/[siteId]/request" options={{ title: 'Request a drawing' }} />
      <Stack.Screen name="sites/[siteId]/upload" options={{ title: 'Upload' }} />
      <Stack.Screen name="sites/[siteId]/drawing/[drawingId]" options={{ title: 'Drawing' }} />
      <Stack.Screen name="sites/[siteId]/seen/[drawingId]" options={{ title: 'Who has seen this' }} />
      <Stack.Screen name="sites/[siteId]/not-seen/index" options={{ title: 'Not seen yet' }} />
      <Stack.Screen name="sites/[siteId]/not-seen/[personId]" options={{ title: 'Not seen yet' }} />
      <Stack.Screen name="sites/[siteId]/new" options={{ title: 'New drawings' }} />
      <Stack.Screen name="sites/[siteId]/assignments" options={{ title: 'Assigned people' }} />
      <Stack.Screen name="sites/[siteId]/invite-code" options={{ title: 'Invite to site' }} />
      <Stack.Screen name="sites/[siteId]/joined" options={{ title: 'Who joined' }} />
      <Stack.Screen name="requests/index" options={{ title: 'Drawing requests', headerShown: false }} />
      <Stack.Screen name="requests/[requestId]" options={{ title: 'Request' }} />
      <Stack.Screen name="invite" options={{ title: 'Invite' }} />
      <Stack.Screen name="people" options={{ title: 'People', headerShown: false }} />
      <Stack.Screen name="company" options={{ title: 'Company' }} />
      <Stack.Screen name="groups/index" options={{ title: 'Groups' }} />
      <Stack.Screen name="groups/[groupId]" options={{ title: 'Group' }} />
    </Stack>
  );
}
