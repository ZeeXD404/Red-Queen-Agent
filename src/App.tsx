/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppShell } from './components/AppShell';
import { RedQueenProvider, useRedQueen } from './context/RedQueenContext';
import { AchievementsScreen } from './screens/AchievementsScreen';
import { AnalyticsScreen } from './screens/AnalyticsScreen';
import { BotsScreen } from './screens/BotsScreen';
import { CallScreen } from './screens/CallScreen';
import { CapabilitiesScreen } from './screens/CapabilitiesScreen';
import { ChannelsScreen } from './screens/ChannelsScreen';
import { ChatScreen } from './screens/ChatScreen';
import { CronJobsScreen } from './screens/CronJobsScreen';
import { FilesScreen } from './screens/FilesScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { InboxScreen } from './screens/InboxScreen';
import { KanbanScreen } from './screens/KanbanScreen';
import { MemoryScreen } from './screens/MemoryScreen';
import { ModelScreen } from './screens/ModelScreen';
import { PetScreen } from './screens/PetScreen';
import { ProfilesScreen } from './screens/ProfilesScreen';
import { ProjectsScreen } from './screens/ProjectsScreen';
import { ProvidersScreen } from './screens/ProvidersScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SystemScreen } from './screens/SystemScreen';
import { WebhooksScreen } from './screens/WebhooksScreen';

const ScreenRouter: React.FC = () => {
  const { activeScreen } = useRedQueen();

  switch (activeScreen) {
    case 'chat':
      return <ChatScreen />;
    case 'call':
      return <CallScreen />;
    case 'history':
      return <HistoryScreen />;
    case 'inbox':
      return <InboxScreen />;
    case 'projects':
      return <ProjectsScreen />;
    case 'bots':
      return <BotsScreen />;
    case 'cron':
      return <CronJobsScreen />;
    case 'webhooks':
      return <WebhooksScreen />;
    case 'kanban':
      return <KanbanScreen />;
    case 'capabilities':
      return <CapabilitiesScreen />;
    case 'memory':
      return <MemoryScreen />;
    case 'models':
      return <ModelScreen />;
    case 'channels':
      return <ChannelsScreen />;
    case 'providers':
      return <ProvidersScreen />;
    case 'system':
      return <SystemScreen />;
    case 'analytics':
      return <AnalyticsScreen />;
    case 'files':
      return <FilesScreen />;
    case 'terminal':
      return <ChatScreen />;
    case 'achievements':
      return <AchievementsScreen />;
    case 'profiles':
      return <ProfilesScreen />;
    case 'pet':
      return <PetScreen />;
    case 'settings':
      return <SettingsScreen />;
    default:
      return <ChatScreen />;
  }
};

export default function App() {
  return (
    <RedQueenProvider>
      <AppShell>
        <ScreenRouter />
      </AppShell>
    </RedQueenProvider>
  );
}
