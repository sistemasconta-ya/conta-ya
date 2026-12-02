'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { getCurrentUserAdminStatus } from '@/lib/admin'
import { getPlatformPricingConfig } from '@/lib/pricing-server'

export interface AdminActionResult {
    success?: boolean
    error?: string
    message?: string
}

function revalidatePricingPaths() {
    revalidatePath('/admin')
    revalidatePath('/dashboard')
    revalidatePath('/professionals')
    revalidatePath('/profile')
    revalidatePath('/appointments')
    revalidatePath('/booking/payment')
}

export async function updateGlobalPricingAction(input: {
    defaultSessionRate: number
    platformFeePercentage: number
    overrideCustomRates?: boolean
}): Promise<AdminActionResult> {
    const { userId, profile, isSuperAdmin } = await getCurrentUserAdminStatus()

    if (!userId || !profile || !isSuperAdmin) {
        return { error: 'No tenés permisos de Super Admin para realizar esta acción.' }
    }

    const rate = Math.round(Number(input.defaultSessionRate) * 100) / 100
    const feePct = Math.round(Number(input.platformFeePercentage) * 100) / 100

    if (!Number.isFinite(rate) || rate < 100 || rate > 10_000_000) {
        return { error: 'La tarifa global debe estar entre $100 y $10.000.000 ARS.' }
    }

    if (!Number.isFinite(feePct) || feePct < 0 || feePct > 100) {
        return { error: 'El porcentaje de comisión de la plataforma debe estar entre 0% y 100%.' }
    }

    try {
        await prisma.$transaction(async (tx) => {
            await tx.platformSettings.upsert({
                where: { id: 'default' },
                update: {
                    defaultSessionRate: rate,
                    platformFeePercentage: feePct,
                    updatedByProfileId: profile.id,
                },
                create: {
                    id: 'default',
                    defaultSessionRate: rate,
                    platformFeePercentage: feePct,
                    updatedByProfileId: profile.id,
                },
            })

            if (input.overrideCustomRates) {
                await tx.professionalProfile.updateMany({
                    data: {
                        hourlyRate: rate,
                        usesGlobalRate: true,
                    },
                })
            } else {
                await tx.professionalProfile.updateMany({
                    where: { usesGlobalRate: true },
                    data: {
                        hourlyRate: rate,
                    },
                })
            }
        })

        revalidatePricingPaths()
        return {
            success: true,
            message: input.overrideCustomRates
                ? 'Tarifa global actualizada y aplicada a todos los profesionales.'
                : 'Tarifa global actualizada para los profesionales adheridos a la tarifa general.',
        }
    } catch (error) {
        console.error('Error actualizando tarifa global:', error)
        return { error: 'No se pudo actualizar la configuración global de tarifas.' }
    }
}

export async function updateProfessionalRateAction(input: {
    professionalProfileId: string
    mode: 'GLOBAL' | 'CUSTOM'
    customRate?: number
}): Promise<AdminActionResult> {
    const { userId, isSuperAdmin } = await getCurrentUserAdminStatus()

    if (!userId || !isSuperAdmin) {
        return { error: 'No tenés permisos de Super Admin para realizar esta acción.' }
    }

    if (!input.professionalProfileId) {
        return { error: 'Falta el identificador del profesional.' }
    }

    try {
        if (input.mode === 'GLOBAL') {
            const config = await getPlatformPricingConfig()

            await prisma.professionalProfile.update({
                where: { id: input.professionalProfileId },
                data: {
                    usesGlobalRate: true,
                    hourlyRate: config.defaultSessionRate,
                },
            })

            revalidatePricingPaths()
            return {
                success: true,
                message: 'El profesional volvió a utilizar la tarifa global vigente.',
            }
        }

        const rate = Math.round(Number(input.customRate) * 100) / 100
        if (!Number.isFinite(rate) || rate < 100 || rate > 10_000_000) {
            return { error: 'La tarifa personalizada debe estar entre $100 y $10.000.000 ARS.' }
        }

        await prisma.professionalProfile.update({
            where: { id: input.professionalProfileId },
            data: {
                usesGlobalRate: false,
                hourlyRate: rate,
            },
        })

        revalidatePricingPaths()
        return {
            success: true,
            message: 'Tarifa personalizada guardada correctamente.',
        }
    } catch (error) {
        console.error('Error actualizando tarifa individual:', error)
        return { error: 'No se pudo actualizar la tarifa del profesional.' }
    }
}
