'use server'

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import { revalidatePath } from 'next/cache'

export interface ProfileActionState {
    error?: string
    success?: boolean
    message?: string
}

export async function updateProfile(
    prevState: ProfileActionState,
    formData: FormData
): Promise<ProfileActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    const fullName = formData.get('fullName') as string
    const phone = formData.get('phone') as string
    const documentId = formData.get('documentId') as string
    const gender = formData.get('gender') as string
    const birthdayStr = formData.get('birthday') as string
    const healthInsurance = formData.get('healthInsurance') as string

    // Professional fields (if applicable)
    const specialty = formData.get('specialty') as string
    const licenseNumber = formData.get('licenseNumber') as string
    const collegeName = formData.get('collegeName') as string
    const proDocumentId = (formData.get('proDocumentId') as string) || documentId
    const bio = formData.get('bio') as string
    const getFormString = (name: string) => {
        const value = formData.get(name)
        return typeof value === 'string' ? value.trim() : ''
    }
    const bankAccountHolderInput = getFormString('bankAccountHolder')
    const bankAccountCbuInput = getFormString('bankAccountCbu').replace(/[\s-]/g, '')
    const bankAccountAliasInput = getFormString('bankAccountAlias')
    const bankAccountTaxId = getFormString('bankAccountTaxId').replace(/[\s-]/g, '')

    if (!phone || !documentId || !gender || !birthdayStr) {
        return { error: 'DNI, teléfono, género y fecha de nacimiento son obligatorios' }
    }

    // Parse birthday safely
    const birthday = new Date(`${birthdayStr}T00:00:00`)
    if (isNaN(birthday.getTime())) {
        return { error: 'Fecha de nacimiento inválida' }
    }

    try {
        const existingProfile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            include: { professionalProfile: true },
        })

        if (!existingProfile) {
            return { error: 'No se encontró el perfil del usuario' }
        }

        // 1. Actualizar datos base del perfil
        const hasProData = specialty || licenseNumber || collegeName || existingProfile.role === 'PROFESSIONAL'

        if (hasProData && bankAccountCbuInput && !/^\d{22}$/.test(bankAccountCbuInput)) {
            return { error: 'El CBU/CVU de respaldo debe tener exactamente 22 dígitos' }
        }

        if (hasProData && bankAccountTaxId && !/^\d{11}$/.test(bankAccountTaxId)) {
            return { error: 'El CUIT/CUIL de respaldo debe tener exactamente 11 dígitos' }
        }

        if (
            hasProData &&
            ((bankAccountHolderInput && bankAccountHolderInput.length > 120) ||
                (bankAccountAliasInput && bankAccountAliasInput.length > 50))
        ) {
            return { error: 'Los datos bancarios superan el largo permitido' }
        }

        await prisma.profile.update({
            where: { id: existingProfile.id },
            data: {
                fullName: fullName && fullName.trim() !== '' ? fullName.trim() : existingProfile.fullName,
                phone,
                documentId,
                gender,
                birthday,
                healthInsurance: healthInsurance || null,
            },
        })

        // 2. Si el usuario es PROFESIONAL o envió datos profesionales, actualizamos/hacemos upsert en ProfessionalProfile
        if (hasProData) {
            const currentLicense = licenseNumber || existingProfile.professionalProfile?.licenseNumber || ''
            const currentCollege = collegeName || existingProfile.professionalProfile?.collegeName || ''
            const currentSpecialty = specialty || existingProfile.professionalProfile?.specialty || ''

            if (currentLicense && currentCollege && currentSpecialty) {
                const pricingConfig = await getPlatformPricingConfig()

                await prisma.professionalProfile.upsert({
                    where: { profileId: existingProfile.id },
                    update: {
                        specialty: currentSpecialty,
                        licenseNumber: currentLicense,
                        collegeName: currentCollege,
                        documentId: proDocumentId || documentId,
                        bio: bio || null,
                        bankAccountHolder: bankAccountHolderInput || null,
                        bankAccountCbu: bankAccountCbuInput || null,
                        bankAccountAlias: bankAccountAliasInput || null,
                        bankAccountTaxId: bankAccountTaxId || null,
                    },
                    create: {
                        profileId: existingProfile.id,
                        specialty: currentSpecialty,
                        licenseNumber: currentLicense,
                        collegeName: currentCollege,
                        documentId: proDocumentId || documentId,
                        hourlyRate: pricingConfig.defaultSessionRate,
                        usesGlobalRate: true,
                        bio: bio || null,
                        bankAccountHolder: bankAccountHolderInput || null,
                        bankAccountCbu: bankAccountCbuInput || null,
                        bankAccountAlias: bankAccountAliasInput || null,
                        bankAccountTaxId: bankAccountTaxId || null,
                    },
                })
            }
        }

        revalidatePath('/dashboard')
        revalidatePath('/profile')
        revalidatePath('/appointments')
        return { success: true, message: 'Perfil actualizado con éxito' }
    } catch (error) {
        console.error('Error al actualizar perfil:', error)
        return { error: 'Ocurrió un error al guardar los cambios en la base de datos' }
    }
}

export interface ToggleAvailabilityResult {
    success?: boolean
    error?: string
    requiresMpConnect?: boolean
    isOnline?: boolean
}

export async function toggleProfessionalAvailability(
    targetState?: boolean
): Promise<ToggleAvailabilityResult> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            include: { professionalProfile: true },
        })

        if (!profile || profile.role !== 'PROFESSIONAL' || !profile.professionalProfile) {
            return { error: 'Perfil profesional no encontrado' }
        }

        const nextState = typeof targetState === 'boolean'
            ? targetState
            : !profile.professionalProfile.isOnline

        // REGLA: Si activa disponibilidad en tiempo real, mpAccessToken es obligatorio
        if (nextState && !profile.professionalProfile.mpAccessToken) {
            return {
                error: 'Para conectarte en línea debes vincular tu cuenta de Mercado Pago.',
                requiresMpConnect: true,
                isOnline: false,
            }
        }

        const updated = await prisma.professionalProfile.update({
            where: { profileId: profile.id },
            data: { isOnline: nextState },
        })

        revalidatePath('/dashboard')
        revalidatePath('/professionals')
        revalidatePath('/profile')

        return { success: true, isOnline: updated.isOnline }
    } catch (error) {
        console.error('Error al actualizar disponibilidad:', error)
        return { error: 'No se pudo cambiar el estado de disponibilidad' }
    }
}
