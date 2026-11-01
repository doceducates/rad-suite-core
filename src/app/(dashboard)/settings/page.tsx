import { getCurrentUser } from '@/services/auth.service';
import { getPacsServers } from '@/services/pacs.service';
import { SettingsTabbedContainer } from '@/components/settings/settings-tabbed-container';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const [user, servers] = await Promise.all([
    getCurrentUser(),
    getPacsServers().catch(() => []),
  ]);

  return <SettingsTabbedContainer user={user} pacsServers={servers} />;
}
