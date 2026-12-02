/**
 * Configuración y utilidades puras (client/server safe) de tarifas y split de Conta YA!.
 * La tarifa es definida exclusivamente por la plataforma / Super Admin.
 */

export const DEFAULT_SESSION_PRICE_ARS = 30000
export const DEFAULT_PLATFORM_FEE_PERCENTAGE = 30
export const PLATFORM_FEE_RATE = 0.3 // 30% Conta YA!
export const PROFESSIONAL_PAYOUT_RATE = 0.7 // 70% Profesional (Mercado Pago descuenta sus comisiones de esta porción)

export interface PlatformPricingConfig {
    defaultSessionRate: number
    platformFeePercentage: number
}

/**
 * Resuelve la tarifa vigente de una sesión en ARS.
 * - Si el profesional usa la tarifa global (`usesGlobalRate !== false`), toma `globalRate`.
 * - Si tiene tarifa personalizada (`usesGlobalRate === false`) y `hourlyRate > 0`, usa `hourlyRate`.
 * - En cualquier otro caso aplica `globalRate` o $30.000 por defecto.
 */
export function resolveSessionPrice(
    hourlyRate?: unknown,
    options?: {
        usesGlobalRate?: boolean | null
        globalRate?: number | null
    }
): number {
    const fallbackGlobal =
        options?.globalRate && Number.isFinite(options.globalRate) && options.globalRate > 0
            ? Math.round(options.globalRate * 100) / 100
            : DEFAULT_SESSION_PRICE_ARS

    if (options?.usesGlobalRate === true) {
        return fallbackGlobal
    }

    if (hourlyRate !== null && hourlyRate !== undefined) {
        const parsed = Number(hourlyRate)
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.round(parsed * 100) / 100
        }
    }

    return fallbackGlobal
}

export interface MarketplaceSplit {
    totalAmount: number
    platformFeePercentage: number
    marketplaceFee: number
    professionalGrossPayout: number
}

/**
 * Calcula la división Conta YA! / Profesional para Checkout Pro (marketplace_fee).
 */
export function calculateMarketplaceSplit(
    totalAmount: number,
    platformFeePercentage = DEFAULT_PLATFORM_FEE_PERCENTAGE
): MarketplaceSplit {
    const cleanTotal = Math.round(totalAmount * 100) / 100
    const cleanPct =
        Number.isFinite(platformFeePercentage) &&
        platformFeePercentage >= 0 &&
        platformFeePercentage <= 100
            ? Math.round(platformFeePercentage * 100) / 100
            : DEFAULT_PLATFORM_FEE_PERCENTAGE

    const marketplaceFee = Math.round(cleanTotal * (cleanPct / 100) * 100) / 100
    const professionalGrossPayout = Math.round((cleanTotal - marketplaceFee) * 100) / 100

    return {
        totalAmount: cleanTotal,
        platformFeePercentage: cleanPct,
        marketplaceFee,
        professionalGrossPayout,
    }
}
