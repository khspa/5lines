import type { Metadata } from 'next';
import AdminDashboard from '@/components/AdminDashboard';
import {
  isAdminAuthenticated,
  isAdminPasswordConfigured,
} from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '數據後台｜動搖',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function AdminPage() {
  const [authenticated, passwordConfigured] = await Promise.all([
    isAdminAuthenticated(),
    Promise.resolve(isAdminPasswordConfigured()),
  ]);

  return (
    <AdminDashboard
      initialAuthenticated={authenticated}
      passwordConfigured={passwordConfigured}
    />
  );
}
