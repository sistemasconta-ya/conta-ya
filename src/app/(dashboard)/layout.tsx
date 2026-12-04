import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentUserAdminStatus } from '@/lib/admin'
import { getActiveCallOrIncomingForProfile } from '@/lib/active-call'
import DashboardLayoutShell from './dashboard-shell'

export default async function AuthenticatedAppLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const [{ profile, isSuperAdmin }, headerStore] = await Promise.all([
        getCurrentUserAdminStatus(),
        headers(),
    ])

    const currentPathname = headerStore.get('x-pathname') || ''
    let activeCallId: string | null = null

    if (profile) {
        const watch = await getActiveCallOrIncomingForProfile(profile.id)
        activeCallId = watch.activeCallId

        const targetCallId = watch.activeCallId || watch.incomingCall?.id || null
        if (
            targetCallId &&
            currentPathname &&
            !currentPathname.startsWith(`/call/${targetCallId}`)
        ) {
            redirect(`/call/${targetCallId}`)
        }
    }

    return (
        <DashboardLayoutShell
            isSuperAdmin={isSuperAdmin}
            initialActiveCallId={activeCallId}
        >
            {children}
        </DashboardLayoutShell>
    )
}
