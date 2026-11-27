import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'

export async function GET(request: Request) {
    const { userId } = await auth()

    if (!userId) {
        redirect('/sign-in')
    }

    const profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        include: { professionalProfile: true },
    })

    if (!profile || profile.role !== 'PROFESSIONAL' || !profile.professionalProfile) {
        redirect('/profile?mp_error=not_a_professional')
    }

    const clientId = process.env.MERCADOPAGO_CLIENT_ID || process.env.MERCADOPAGO_APP_ID

    if (!clientId) {
        console.warn('MERCADOPAGO_CLIENT_ID o MERCADOPAGO_APP_ID no está configurado en el servidor')
        redirect('/profile?mp_error=missing_config')
    }

    const url = new URL(request.url)
    const redirectUri = `${url.origin}/api/mercadopago/callback`

    const statePayload = {
        userId,
        profileId: profile.id,
        timestamp: Date.now(),
    }
    const state = Buffer.from(JSON.stringify(statePayload)).toString('base64url')

    const authUrl = `https://auth.mercadopago.com/authorization?client_id=${clientId}&response_type=code&platform_id=mp&state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`

    redirect(authUrl)
}
