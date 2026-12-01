/**
 * Configuración centralizada de tarifas y división de ingresos de Conta YA!.
 * La tarifa es definida exclusivamente por la plataforma (no editable por los profesionales).
 */

export const DEFAULT_SESSION_PRICE_ARS = 30000
export const PLATFORM_FEE_RATE = 0.3 // 30% Conta YA!
export const PROFESSIONAL_PAYOUT_RATE = 0.7 // 70% Profesional (Mercado Pago descuenta sus comisiones de esta porción)

/**
 * Resuelve la tarifa vigente de una sesión en ARS.
 * Si el perfil tiene un valor <= 0 o nulo, aplica la tarifa general de $30.000.
 */
export function resolveSessionPrice(hourlyRate?: unknown): number {
    if (hourlyRate !== null && hourlyRate !== undefined) {
        const parsed = Number(hourlyRate)
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.round(parsed * 100) / 100
        }
    }
    return DEFAULT_SESSION_PRICE_ARS
}

export interface MarketplaceSplit {
    totalAmount: number
    marketplaceFee: number
    professionalGrossPayout: number
}

/**
 * Calcula la división 30% Conta YA! / 70% Profesional para Checkout Pro (marketplace_fee).
 */
export function calculateMarketplaceSplit(totalAmount: number): MarketplaceSplit {
    const cleanTotal = Math.round(totalAmount * 100) / 100
    const marketplaceFee = Math.round(cleanTotal * PLATFORM_FEE_RATE * 100) / 100
    const professionalGrossPayout = Math.round((cleanTotal - marketplaceFee) * 100) / 100

    return {
        totalAmount: cleanTotal,
        marketplaceFee,
        professionalGrossPayout,
    }
}
