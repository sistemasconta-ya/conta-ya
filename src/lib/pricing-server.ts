import { prisma } from '@/lib/prisma'
import {
    DEFAULT_PLATFORM_FEE_PERCENTAGE,
    DEFAULT_SESSION_PRICE_ARS,
    PlatformPricingConfig,
} from '@/lib/pricing'

/**
 * Obtiene la configuración global de tarifas desde PostgreSQL (con creación automática o fallback seguro).
 */
export async function getPlatformPricingConfig(): Promise<PlatformPricingConfig> {
    try {
        let settings = await prisma.platformSettings.findUnique({
            where: { id: 'default' },
        })

        if (!settings) {
            settings = await prisma.platformSettings.create({
                data: {
                    id: 'default',
                    defaultSessionRate: DEFAULT_SESSION_PRICE_ARS,
                    platformFeePercentage: DEFAULT_PLATFORM_FEE_PERCENTAGE,
                },
            })
        }

        const defaultSessionRate = Number(settings.defaultSessionRate)
        const platformFeePercentage = Number(settings.platformFeePercentage)

        return {
            defaultSessionRate:
                Number.isFinite(defaultSessionRate) && defaultSessionRate > 0
                    ? defaultSessionRate
                    : DEFAULT_SESSION_PRICE_ARS,
            platformFeePercentage:
                Number.isFinite(platformFeePercentage) &&
                platformFeePercentage >= 0 &&
                platformFeePercentage <= 100
                    ? platformFeePercentage
                    : DEFAULT_PLATFORM_FEE_PERCENTAGE,
        }
    } catch (error) {
        console.warn('Fallback a configuración de tarifas por defecto:', error)
        return {
            defaultSessionRate: DEFAULT_SESSION_PRICE_ARS,
            platformFeePercentage: DEFAULT_PLATFORM_FEE_PERCENTAGE,
        }
    }
}
