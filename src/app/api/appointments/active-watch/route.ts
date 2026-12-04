import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getActiveCallOrIncomingForProfile } from '@/lib/active-call'

export const dynamic = 'force-dynamic'

export async function GET() {
    const { userId } = await auth()

    if (!userId) {
        return NextResponse.json({ activeCallId: null, incomingCall: null }, { status: 401 })
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true },
        })

        if (!profile) {
            return NextResponse.json({ activeCallId: null, incomingCall: null })
        }

        const result = await getActiveCallOrIncomingForProfile(profile.id)
        return NextResponse.json(result, {
            headers: { 'Cache-Control': 'no-store' },
        })
    } catch (error) {
        console.error('Error en active-watch:', error)
        return NextResponse.json({ activeCallId: null, incomingCall: null }, { status: 500 })
    }
}
