import { auth, currentUser } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import type { Profile } from '@prisma/client'

function getConfiguredSuperAdminEmails(): string[] {
    const raw =
        process.env.SUPER_ADMIN_EMAILS ||
        process.env.ADMIN_EMAILS ||
        ''

    return raw
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
}

export function isSuperAdminUser(profile: Pick<Profile, 'role' | 'email'> | null | undefined): boolean {
    if (!profile) return false
    if (profile.role === 'ADMIN') return true

    const allowlist = getConfiguredSuperAdminEmails()
    if (allowlist.length === 0) return false

    return allowlist.includes(profile.email.trim().toLowerCase())
}

export async function getCurrentUserAdminStatus(): Promise<{
    userId: string | null
    profile: Profile | null
    isSuperAdmin: boolean
}> {
    const { userId } = await auth()
    if (!userId) {
        return { userId: null, profile: null, isSuperAdmin: false }
    }

    let profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
    })

    if (!profile) {
        const user = await currentUser()
        if (user) {
            const email = user.emailAddresses[0]?.emailAddress || ''
            const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Usuario'
            const allowlist = getConfiguredSuperAdminEmails()
            const isAllowlisted = allowlist.includes(email.trim().toLowerCase())

            profile = await prisma.profile.create({
                data: {
                    clerkId: userId,
                    email,
                    fullName,
                    role: isAllowlisted ? 'ADMIN' : 'PATIENT',
                },
            })
        }
    }

    return {
        userId,
        profile,
        isSuperAdmin: isSuperAdminUser(profile),
    }
}
