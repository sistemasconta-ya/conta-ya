/**
 * Configuración y utilidades puras (client/server safe) de tarifas y split de Conta YA!.
 * La tarifa es definida exclusivamente por la plataforma / Super Admin.
 */

export const DEFAULT_SESSION_PRICE_ARS = 30000
export const DEFAULT_PLATFORM_FEE_PERCENTAGE = 30
export const PLATFORM_FEE_RATE = 0.3 // 30% Conta YA!
export const PROFESSIONAL_PAYOUT_RATE = 0.7 // 70% Profesional (Mercado Pago descuenta sus comisiones de esta porción)
export const EXTENSION_DURATION_MINUTES = 20
export const EXTENSION_GRACE_MINUTES = 3
export const FIVE_MINUTES_WARNING_SECONDS = 300

export interface PlatformPricingConfig {
    defaultSessionRate: number
    platformFeePercentage: number
}

/**
 * Calcula el precio de la extensión de hasta 20 minutos proporcional al valor base de 30 minutos (2/3).
 * Ej: sobre $30.000 -> $20.000.
 */
export function resolveExtensionPrice(baseSessionPrice: number): number {
    const cleanBase =
        Number.isFinite(baseSessionPrice) && baseSessionPrice > 0
            ? baseSessionPrice
            : DEFAULT_SESSION_PRICE_ARS
    return Math.round(cleanBase * (EXTENSION_DURATION_MINUTES / 30) * 100) / 100
}

/**
 * Devuelve la fecha/hora exacta de finalización programada de la sesión.
 */
export function getAppointmentEffectiveEndsAt(appt: {
    endsAt?: Date | string | null
    startedAt?: Date | string | null
    durationMinutes: number
}): Date | null {
    if (appt.endsAt) {
        const parsed = new Date(appt.endsAt)
        if (!Number.isNaN(parsed.getTime())) return parsed
    }
    if (appt.startedAt) {
        const startMs = new Date(appt.startedAt).getTime()
        if (Number.isFinite(startMs)) {
            return new Date(startMs + appt.durationMinutes * 60_000)
        }
    }
    return null
}

/**
 * Verifica si la consulta sigue dentro de su ventana activa (endsAt o período de gracia de 3 min por pago en curso).
 */
export function isAppointmentWithinActiveWindow(
    appt: {
        endsAt?: Date | string | null
        startedAt?: Date | string | null
        durationMinutes: number
        extensionPendingUntil?: Date | string | null
    },
    nowMs = Date.now()
): boolean {
    const endsAtDate = getAppointmentEffectiveEndsAt(appt)
    const endsAtMs = endsAtDate ? endsAtDate.getTime() : 0
    const graceMs = appt.extensionPendingUntil
        ? new Date(appt.extensionPendingUntil).getTime()
        : 0

    const deadlineMs = Math.max(endsAtMs, Number.isFinite(graceMs) ? graceMs : 0)
    if (deadlineMs === 0) return true
    return nowMs < deadlineMs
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
