import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { getMercadoPagoConfig, getMercadoPagoRedirectUri } from '@/lib/mercadopago'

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

    const { clientId } = getMercadoPagoConfig()

    if (!clientId) {
        console.warn('MERCADOPAGO_CLIENT_ID / MP_CLIENT_ID no está configurado en el servidor')
        redirect('/profile?mp_error=missing_config')
    }

    const redirectUri = getMercadoPagoRedirectUri(request.url)

    const statePayload = {
        userId,
        profileId: profile.id,
        timestamp: Date.now(),
    }
    const state = Buffer.from(JSON.stringify(statePayload)).toString('base64url')

    const authUrl = `https://auth.mercadopago.com/authorization?client_id=${clientId}&response_type=code&platform_id=mp&state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`

    redirect(authUrl)
}
