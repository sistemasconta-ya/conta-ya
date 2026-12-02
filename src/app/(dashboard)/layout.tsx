import { getCurrentUserAdminStatus } from '@/lib/admin'
import DashboardLayoutShell from './dashboard-shell'

export default async function AuthenticatedAppLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const { isSuperAdmin } = await getCurrentUserAdminStatus()

    return (
        <DashboardLayoutShell isSuperAdmin={isSuperAdmin}>
            {children}
        </DashboardLayoutShell>
    )
}
