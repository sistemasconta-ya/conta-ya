import { auth, currentUser } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { prisma } from '@/lib/prisma'
import { resolveSessionPrice } from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import EditProfileForm from '@/components/forms/EditProfileForm'

export default async function ProfilePage() {
    const { userId } = await auth()

    if (!userId) {
        redirect('/sign-in')
    }

    // 1. Cargar el perfil del usuario desde Supabase/Prisma incluyendo datos profesionales
    let profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        include: {
            professionalProfile: true,
        },
    })

    // Si aún no existe el registro en la base de datos (por ejemplo, primer login), auto-crear perfil base
    if (!profile) {
        const user = await currentUser()
        if (user) {
            const userEmail = user.emailAddresses[0]?.emailAddress || ''
            const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Usuario'

            profile = await prisma.profile.create({
                data: {
                    clerkId: userId,
                    email: userEmail,
                    fullName: fullName,
                    role: 'PATIENT',
                },
                include: {
                    professionalProfile: true,
                },
            })
        }
    }

    if (!profile) {
        redirect('/sign-in')
    }

    const pricingConfig = await getPlatformPricingConfig()

    // 2. Serializar datos profesionales sin exponer tokens sensibles de Mercado Pago
    const professionalProfileData = profile.professionalProfile
        ? {
              id: profile.professionalProfile.id,
              profileId: profile.professionalProfile.profileId,
              licenseNumber: profile.professionalProfile.licenseNumber,
              collegeName: profile.professionalProfile.collegeName,
              specialty: profile.professionalProfile.specialty,
              documentId: profile.professionalProfile.documentId,
              documentUrl: profile.professionalProfile.documentUrl,
              verificationStatus: profile.professionalProfile.verificationStatus,
              verificationNotes: profile.professionalProfile.verificationNotes,
              isOnline: profile.professionalProfile.isOnline,
              isBusy: profile.professionalProfile.isBusy,
              bio: profile.professionalProfile.bio,
              hourlyRate: resolveSessionPrice(profile.professionalProfile.hourlyRate, {
                  usesGlobalRate: profile.professionalProfile.usesGlobalRate,
                  globalRate: pricingConfig.defaultSessionRate,
              }),
              bankAccountHolder: profile.professionalProfile.bankAccountHolder,
              bankAccountCbu: profile.professionalProfile.bankAccountCbu,
              bankAccountAlias: profile.professionalProfile.bankAccountAlias,
              bankAccountTaxId: profile.professionalProfile.bankAccountTaxId,
              mpUserId: profile.professionalProfile.mpUserId,
              isMpConnected: Boolean(profile.professionalProfile.mpAccessToken),
              createdAt: profile.professionalProfile.createdAt,
              updatedAt: profile.professionalProfile.updatedAt,
          }
        : null

    const profileData = {
        ...profile,
        professionalProfile: professionalProfileData,
    }

    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-xs text-slate-500">Cargando perfil...</div>}>
            <EditProfileForm profile={profileData} />
        </Suspense>
    )
}
