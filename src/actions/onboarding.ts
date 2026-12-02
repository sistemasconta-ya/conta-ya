'use server'

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import { revalidatePath } from 'next/cache'

export interface OnboardingState {
    error?: string
    success?: boolean
}

export async function completeProfessionalOnboarding(
    prevState: OnboardingState,
    formData: FormData
): Promise<OnboardingState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    const getFormString = (name: string) => {
        const value = formData.get(name)
        return typeof value === 'string' ? value.trim() : ''
    }

    const specialty = getFormString('specialty')
    const licenseNumber = getFormString('licenseNumber')
    const collegeName = getFormString('collegeName')
    const documentId = getFormString('documentId')
    const bankAccountHolder = getFormString('bankAccountHolder')
    const bankAccountCbu = getFormString('bankAccountCbu').replace(/[\s-]/g, '')
    const bankAccountAlias = getFormString('bankAccountAlias') || null
    const bankAccountTaxIdInput = getFormString('bankAccountTaxId').replace(/[\s-]/g, '')
    const bankAccountTaxId = bankAccountTaxIdInput
        ? bankAccountTaxIdInput
        : null

    if (
        !specialty ||
        !licenseNumber ||
        !collegeName ||
        !documentId ||
        !bankAccountHolder ||
        !bankAccountCbu
    ) {
        return { error: 'Todos los campos obligatorios deben ser completados' }
    }

    if (!/^\d{22}$/.test(bankAccountCbu)) {
        return { error: 'El CBU/CVU debe tener exactamente 22 dígitos' }
    }

    if (bankAccountTaxId && !/^\d{11}$/.test(bankAccountTaxId)) {
        return { error: 'El CUIT/CUIL debe tener exactamente 11 dígitos' }
    }

    if (
        specialty.length > 120 ||
        licenseNumber.length > 100 ||
        collegeName.length > 160 ||
        documentId.length > 50 ||
        bankAccountHolder.length > 120 ||
        (bankAccountAlias && bankAccountAlias.length > 50)
    ) {
        return { error: 'Uno o más campos superan el largo permitido' }
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
        })

        if (!profile) {
            return { error: 'No se encontró el perfil de usuario' }
        }

        const pricingConfig = await getPlatformPricingConfig()

        await prisma.$transaction([
            prisma.profile.update({
                where: { id: profile.id },
                data: {
                    role: 'PROFESSIONAL',
                    documentId,
                },
            }),
            prisma.professionalProfile.upsert({
                where: { profileId: profile.id },
                update: {
                    specialty,
                    licenseNumber,
                    collegeName,
                    documentId,
                    bankAccountHolder,
                    bankAccountCbu,
                    bankAccountAlias,
                    bankAccountTaxId,
                },
                create: {
                    profileId: profile.id,
                    specialty,
                    licenseNumber,
                    collegeName,
                    documentId,
                    hourlyRate: pricingConfig.defaultSessionRate,
                    usesGlobalRate: true,
                    bankAccountHolder,
                    bankAccountCbu,
                    bankAccountAlias,
                    bankAccountTaxId,
                },
            }),
        ])

        revalidatePath('/dashboard')
        revalidatePath('/profile')
        return { success: true }
    } catch (error) {
        console.error('Error en onboarding profesional:', error)
        return { error: 'Ocurrió un error al guardar los datos o la matrícula/documento ya está registrada' }
    }
}
