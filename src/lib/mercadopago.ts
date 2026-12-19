import { prisma } from '@/lib/prisma'
import {
    calculateMarketplaceSplit,
    EXTENSION_DURATION_MINUTES,
    getAppointmentEffectiveEndsAt,
    resolveExtensionPrice,
    resolveSessionPrice,
} from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'

/**
 * Utilidad unificada para credenciales y configuración de Mercado Pago Marketplace.
 * Soporta de forma transparente los prefijos MERCADOPAGO_* y MP_*,
 * sanitizando espacios, comillas accidentales y trailing slashes.
 */

export interface MercadoPagoConfig {
    clientId: string | undefined
    clientSecret: string | undefined
    accessToken: string | undefined
    appUrl: string
}

export function getMercadoPagoConfig(): MercadoPagoConfig {
    const clean = (val: string | undefined) => {
        if (!val) return undefined
        const trimmed = val.trim()
        // Remover comillas envolventes si fueron añadidas por error en el .env
        return trimmed.replace(/^["'](.*)["']$/, '$1').trim() || undefined
    }

    const clientId = clean(
        process.env.MERCADOPAGO_CLIENT_ID ||
        process.env.MP_CLIENT_ID ||
        process.env.MERCADOPAGO_APP_ID
    )

    const clientSecret = clean(
        process.env.MERCADOPAGO_CLIENT_SECRET ||
        process.env.MP_CLIENT_SECRET
    )

    const accessToken = clean(
        process.env.MERCADOPAGO_ACCESS_TOKEN ||
        process.env.MP_ACCESS_TOKEN
    )

    const rawAppUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000')

    const appUrl = (clean(rawAppUrl) || 'http://localhost:3000').replace(/\/$/, '')

    return {
        clientId,
        clientSecret,
        accessToken,
        appUrl,
    }
}

/**
 * Retorna la URL de callback OAuth para Mercado Pago
 */
export function getMercadoPagoRedirectUri(requestUrl?: string): string {
    const { appUrl } = getMercadoPagoConfig()

    if (requestUrl) {
        try {
            const url = new URL(requestUrl)
            // Si la petición se origina en localhost, usamos el origen local para desarrollo
            if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
                return `${url.origin}/api/mercadopago/callback`
            }
        } catch {
            // fallback a appUrl
        }
    }

    return `${appUrl}/api/mercadopago/callback`
}

/**
 * Determina la URL base para redirecciones del navegador (back_urls).
 * Respeta localhost en desarrollo local y usa appUrl en producción.
 */
export function getEffectiveBrowserUrl(requestUrl?: string): string {
    const { appUrl } = getMercadoPagoConfig()

    if (requestUrl) {
        try {
            const url = new URL(requestUrl)
            if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
                return url.origin
            }
        } catch {
            // fallback a appUrl
        }
    }

    return appUrl
}

interface RefreshableMpProfile {
    id: string
    mpAccessToken: string | null
    mpRefreshToken: string | null
    mpTokenExpiresAt: Date | null
}

/**
 * Devuelve un mpAccessToken válido para el profesional.
 * Si el token está vencido (o vence dentro de las próximas 24 horas) y existe mpRefreshToken,
 * lo renueva vía OAuth y actualiza Prisma.
 */
export async function ensureValidProfessionalMpToken(
    proProfile: RefreshableMpProfile
): Promise<string | null> {
    if (!proProfile.mpAccessToken) return null

    const bufferMs = 24 * 60 * 60 * 1000
    const isExpiringSoon =
        proProfile.mpTokenExpiresAt !== null &&
        proProfile.mpTokenExpiresAt.getTime() <= Date.now() + bufferMs

    if (!isExpiringSoon || !proProfile.mpRefreshToken) {
        return proProfile.mpAccessToken
    }

    const { clientId, clientSecret } = getMercadoPagoConfig()
    if (!clientId || !clientSecret) {
        return proProfile.mpAccessToken
    }

    try {
        const res = await fetch('https://api.mercadopago.com/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_id: clientId,
                client_secret: clientSecret,
                grant_type: 'refresh_token',
                refresh_token: proProfile.mpRefreshToken,
            }),
        })

        if (!res.ok) {
            console.warn('No se pudo refrescar el token OAuth de MP:', res.status)
            return proProfile.mpAccessToken
        }

        const data = await res.json()
        if (!data?.access_token) {
            return proProfile.mpAccessToken
        }

        const expiresAt = data.expires_in
            ? new Date(Date.now() + Number(data.expires_in) * 1000)
            : null

        await prisma.professionalProfile.update({
            where: { id: proProfile.id },
            data: {
                mpAccessToken: data.access_token,
                mpRefreshToken: data.refresh_token || proProfile.mpRefreshToken,
                mpTokenExpiresAt: expiresAt,
            },
        })

        return data.access_token as string
    } catch (error) {
        console.error('Error refrescando token OAuth de Mercado Pago:', error)
        return proProfile.mpAccessToken
    }
}

export interface MercadoPagoFeeDetail {
    type?: string
    amount?: number
}

export interface MercadoPagoChargeDetail {
    type?: string
    name?: string
    amounts?: {
        original?: number
        refunded?: number
    }
}

export interface MercadoPagoPaymentResponse {
    id: number | string
    status?: string
    status_detail?: string
    external_reference?: string | null
    metadata?: {
        appointment_id?: string
        payment_type?: string
        transaction_id?: string
    } | null
    transaction_amount?: number
    money_release_date?: string | null
    money_release_status?: string | null
    fee_details?: MercadoPagoFeeDetail[]
    charges_details?: MercadoPagoChargeDetail[]
    transaction_details?: {
        net_received_amount?: number
        total_paid_amount?: number
    }
}

export function extractMercadoPagoPaymentDetails(payment: MercadoPagoPaymentResponse) {
    const applicationFee = payment.fee_details
        ?.filter((fee) => fee.type === 'application_fee')
        .reduce((acc, fee) => acc + (Number(fee.amount) || 0), 0)

    const mpProcessingFee = payment.fee_details
        ?.filter((fee) => fee.type && fee.type !== 'application_fee')
        .reduce((acc, fee) => acc + (Number(fee.amount) || 0), 0)

    const mpTaxWithholding = payment.charges_details
        ?.filter((charge) => charge.type === 'tax')
        .reduce(
            (acc, charge) =>
                acc +
                Math.max(
                    0,
                    (Number(charge.amounts?.original) || 0) -
                        (Number(charge.amounts?.refunded) || 0)
                ),
            0
        )

    const parsedReleaseDate = payment.money_release_date
        ? new Date(payment.money_release_date)
        : null
    const moneyReleaseDate =
        parsedReleaseDate && !Number.isNaN(parsedReleaseDate.getTime())
            ? parsedReleaseDate
            : null

    const moneyReleaseStatus = payment.money_release_status
        ? String(payment.money_release_status).toLowerCase()
        : null

    return {
        applicationFee:
            typeof applicationFee === 'number' && applicationFee > 0
                ? Math.round(applicationFee * 100) / 100
                : null,
        mpProcessingFee:
            typeof mpProcessingFee === 'number' && mpProcessingFee > 0
                ? Math.round(mpProcessingFee * 100) / 100
                : 0,
        mpTaxWithholding:
            typeof mpTaxWithholding === 'number' && mpTaxWithholding > 0
                ? Math.round(mpTaxWithholding * 100) / 100
                : 0,
        moneyReleaseDate,
        moneyReleaseStatus,
    }
}

export async function fetchMercadoPagoPayment(
    paymentId: string,
    token: string
): Promise<MercadoPagoPaymentResponse | null> {
    try {
        const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            cache: 'no-store',
        })

        if (!res.ok) return null
        return (await res.json()) as MercadoPagoPaymentResponse
    } catch {
        return null
    }
}

export interface ReconcilePaymentResult {
    ok: boolean
    appointmentId?: string
    mpStatus?: string
    paymentType?: 'INITIAL' | 'EXTENSION'
    alreadyProcessed?: boolean
    reason?: string
}

/**
 * Consulta un pago en Mercado Pago y sincroniza Transaction y Appointment de forma idempotente.
 * Soporta tanto el pago inicial (INITIAL) como extensiones de sesión (EXTENSION, +20 minutos).
 */
export async function reconcileMercadoPagoPayment(
    paymentId: string,
    options?: {
        collectorMpUserId?: string | null
        appointmentIdHint?: string | null
        paymentTypeHint?: 'INITIAL' | 'EXTENSION'
    }
): Promise<ReconcilePaymentResult> {
    const cleanPaymentId = String(paymentId).trim()
    if (!cleanPaymentId) {
        return { ok: false, reason: 'missing_payment_id' }
    }

    const candidateTokens: string[] = []

    // 1. Si tenemos el mpUserId del vendedor (en webhook), buscamos su token
    if (options?.collectorMpUserId) {
        const proByMpUser = await prisma.professionalProfile.findFirst({
            where: { mpUserId: String(options.collectorMpUserId) },
            select: {
                id: true,
                mpAccessToken: true,
                mpRefreshToken: true,
                mpTokenExpiresAt: true,
            },
        })
        if (proByMpUser?.mpAccessToken) {
            const validToken = await ensureValidProfessionalMpToken(proByMpUser)
            if (validToken) candidateTokens.push(validToken)
        }
    }

    // 2. Si tenemos appointmentIdHint (por ej. retorno de Checkout Pro), buscamos el token del profesional asignado
    if (options?.appointmentIdHint) {
        const appt = await prisma.appointment.findUnique({
            where: { id: options.appointmentIdHint },
            select: {
                professional: {
                    select: {
                        professionalProfile: {
                            select: {
                                id: true,
                                mpAccessToken: true,
                                mpRefreshToken: true,
                                mpTokenExpiresAt: true,
                            },
                        },
                    },
                },
            },
        })
        const pro = appt?.professional?.professionalProfile
        if (pro?.mpAccessToken) {
            const validToken = await ensureValidProfessionalMpToken(pro)
            if (validToken && !candidateTokens.includes(validToken)) {
                candidateTokens.push(validToken)
            }
        }
    }

    // 3. Fallback al token general de la plataforma
    const { accessToken: platformToken } = getMercadoPagoConfig()
    if (platformToken && !candidateTokens.includes(platformToken)) {
        candidateTokens.push(platformToken)
    }

    let payment: MercadoPagoPaymentResponse | null = null
    for (const token of candidateTokens) {
        payment = await fetchMercadoPagoPayment(cleanPaymentId, token)
        if (payment) break
    }

    if (!payment) {
        return { ok: false, reason: 'payment_not_found_or_unauthorized' }
    }

    const externalRef = payment.external_reference || ''
    let paymentType: 'INITIAL' | 'EXTENSION' = options?.paymentTypeHint || 'INITIAL'
    let appointmentId = options?.appointmentIdHint || ''
    let extensionTxIdHint: string | null = payment.metadata?.transaction_id || null

    if (externalRef.startsWith('ext:')) {
        const parts = externalRef.split(':')
        paymentType = 'EXTENSION'
        if (parts[1]) appointmentId = parts[1]
        if (parts[2]) extensionTxIdHint = parts[2]
    } else {
        if (payment.metadata?.payment_type === 'EXTENSION') {
            paymentType = 'EXTENSION'
        }
        if (externalRef) {
            appointmentId = externalRef
        } else if (payment.metadata?.appointment_id) {
            appointmentId = payment.metadata.appointment_id
        }
    }

    if (!appointmentId) {
        return { ok: false, mpStatus: payment.status, reason: 'missing_external_reference' }
    }

    const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: {
            professional: {
                include: {
                    professionalProfile: {
                        select: {
                            hourlyRate: true,
                            usesGlobalRate: true,
                        },
                    },
                },
            },
        },
    })

    if (!appointment) {
        return { ok: false, appointmentId, mpStatus: payment.status, reason: 'appointment_not_found' }
    }

    const pricingConfig = await getPlatformPricingConfig()
    const baseSessionPrice = resolveSessionPrice(appointment.professional?.professionalProfile?.hourlyRate, {
        usesGlobalRate: appointment.professional?.professionalProfile?.usesGlobalRate,
        globalRate: pricingConfig.defaultSessionRate,
    })

    const totalAmount =
        typeof payment.transaction_amount === 'number' && payment.transaction_amount > 0
            ? Math.round(payment.transaction_amount * 100) / 100
            : paymentType === 'EXTENSION'
            ? resolveExtensionPrice(baseSessionPrice)
            : baseSessionPrice

    const split = calculateMarketplaceSplit(totalAmount, pricingConfig.platformFeePercentage)
    const mpDetails = extractMercadoPagoPaymentDetails(payment)

    const platformFee = mpDetails.applicationFee ?? split.marketplaceFee

    const netReceivedFromMp = payment.transaction_details?.net_received_amount
    const professionalPayout =
        typeof netReceivedFromMp === 'number' && netReceivedFromMp > 0
            ? Math.round(netReceivedFromMp * 100) / 100
            : split.professionalGrossPayout

    const mpStatus = payment.status || 'unknown'
    const mpPaymentIdStr = String(payment.id)

    if (mpStatus === 'approved') {
        const txStatus = mpDetails.moneyReleaseStatus === 'released' ? 'RELEASED' : 'ESCROW'
        const syncedAt = new Date()

        if (paymentType === 'EXTENSION') {
            const extensionResult = await prisma.$transaction(async (tx) => {
                // Idempotencia: verificar si este paymentId de MP o esta tx de extensión ya fue acreditada
                const alreadyByGateway = await tx.transaction.findFirst({
                    where: {
                        gatewayPaymentId: mpPaymentIdStr,
                        status: { in: ['ESCROW', 'RELEASED'] },
                    },
                    select: { id: true },
                })

                if (alreadyByGateway) {
                    await tx.transaction.update({
                        where: { id: alreadyByGateway.id },
                        data: {
                            status: txStatus,
                            moneyReleaseDate: mpDetails.moneyReleaseDate,
                            moneyReleaseStatus: mpDetails.moneyReleaseStatus,
                            mpProcessingFee: mpDetails.mpProcessingFee,
                            mpTaxWithholding: mpDetails.mpTaxWithholding,
                            mpSyncedAt: syncedAt,
                        },
                    })
                    return { alreadyProcessed: true }
                }

                const pendingTarget = extensionTxIdHint
                    ? await tx.transaction.findUnique({
                          where: { id: extensionTxIdHint },
                          select: { id: true, status: true },
                      })
                    : await tx.transaction.findFirst({
                          where: {
                              appointmentId,
                              type: 'EXTENSION',
                              status: 'PENDING',
                          },
                          orderBy: { createdAt: 'desc' },
                          select: { id: true, status: true },
                      })

                if (pendingTarget && ['ESCROW', 'RELEASED'].includes(pendingTarget.status)) {
                    return { alreadyProcessed: true }
                }

                if (pendingTarget) {
                    await tx.transaction.update({
                        where: { id: pendingTarget.id },
                        data: {
                            amountTotal: totalAmount,
                            platformFee,
                            professionalPayout,
                            status: txStatus,
                            provider: 'MERCADOPAGO',
                            gatewayPaymentId: mpPaymentIdStr,
                            moneyReleaseDate: mpDetails.moneyReleaseDate,
                            moneyReleaseStatus: mpDetails.moneyReleaseStatus,
                            mpProcessingFee: mpDetails.mpProcessingFee,
                            mpTaxWithholding: mpDetails.mpTaxWithholding,
                            mpSyncedAt: syncedAt,
                        },
                    })
                } else {
                    await tx.transaction.create({
                        data: {
                            appointmentId,
                            type: 'EXTENSION',
                            amountTotal: totalAmount,
                            platformFee,
                            professionalPayout,
                            status: txStatus,
                            provider: 'MERCADOPAGO',
                            gatewayPaymentId: mpPaymentIdStr,
                            moneyReleaseDate: mpDetails.moneyReleaseDate,
                            moneyReleaseStatus: mpDetails.moneyReleaseStatus,
                            mpProcessingFee: mpDetails.mpProcessingFee,
                            mpTaxWithholding: mpDetails.mpTaxWithholding,
                            mpSyncedAt: syncedAt,
                        },
                    })
                }

                const currentAppt = await tx.appointment.findUnique({
                    where: { id: appointmentId },
                    select: {
                        startedAt: true,
                        endsAt: true,
                        durationMinutes: true,
                    },
                })

                const currentEndsAtMs =
                    (currentAppt ? getAppointmentEffectiveEndsAt(currentAppt)?.getTime() : null) ??
                    Date.now()
                const newEndsAt = new Date(
                    Math.max(currentEndsAtMs, Date.now()) + EXTENSION_DURATION_MINUTES * 60_000
                )

                await tx.appointment.update({
                    where: { id: appointmentId },
                    data: {
                        endsAt: newEndsAt,
                        durationMinutes: { increment: EXTENSION_DURATION_MINUTES },
                        extensionCount: { increment: 1 },
                        extensionPendingUntil: null,
                    },
                })

                return { alreadyProcessed: false }
            })

            return {
                ok: true,
                appointmentId,
                mpStatus,
                paymentType: 'EXTENSION',
                alreadyProcessed: extensionResult.alreadyProcessed,
            }
        }

        // Pago INITIAL
        const nextAppointmentStatus = appointment.professionalId ? 'ACCEPTED' : 'SEARCHING'

        await prisma.$transaction(async (tx) => {
            const existingInitial = await tx.transaction.findFirst({
                where: {
                    OR: [
                        { gatewayPaymentId: mpPaymentIdStr },
                        { appointmentId, type: 'INITIAL' },
                    ],
                },
                orderBy: { createdAt: 'desc' },
                select: { id: true },
            })

            if (existingInitial) {
                await tx.transaction.update({
                    where: { id: existingInitial.id },
                    data: {
                        amountTotal: totalAmount,
                        platformFee,
                        professionalPayout,
                        status: txStatus,
                        provider: 'MERCADOPAGO',
                        gatewayPaymentId: mpPaymentIdStr,
                        moneyReleaseDate: mpDetails.moneyReleaseDate,
                        moneyReleaseStatus: mpDetails.moneyReleaseStatus,
                        mpProcessingFee: mpDetails.mpProcessingFee,
                        mpTaxWithholding: mpDetails.mpTaxWithholding,
                        mpSyncedAt: syncedAt,
                    },
                })
            } else {
                await tx.transaction.create({
                    data: {
                        appointmentId,
                        type: 'INITIAL',
                        amountTotal: totalAmount,
                        platformFee,
                        professionalPayout,
                        status: txStatus,
                        provider: 'MERCADOPAGO',
                        gatewayPaymentId: mpPaymentIdStr,
                        moneyReleaseDate: mpDetails.moneyReleaseDate,
                        moneyReleaseStatus: mpDetails.moneyReleaseStatus,
                        mpProcessingFee: mpDetails.mpProcessingFee,
                        mpTaxWithholding: mpDetails.mpTaxWithholding,
                        mpSyncedAt: syncedAt,
                    },
                })
            }

            await tx.appointment.updateMany({
                where: {
                    id: appointmentId,
                    status: 'PENDING_PAYMENT',
                },
                data: {
                    status: nextAppointmentStatus,
                },
            })
        })
    } else if (mpStatus === 'rejected' || mpStatus === 'cancelled') {
        if (paymentType === 'EXTENSION') {
            await prisma.$transaction([
                prisma.transaction.updateMany({
                    where: extensionTxIdHint
                        ? { id: extensionTxIdHint, status: 'PENDING' }
                        : { appointmentId, type: 'EXTENSION', status: 'PENDING' },
                    data: {
                        status: 'FAILED',
                        gatewayPaymentId: mpPaymentIdStr,
                    },
                }),
                prisma.appointment.update({
                    where: { id: appointmentId },
                    data: { extensionPendingUntil: null },
                }),
            ])
        } else {
            await prisma.transaction.updateMany({
                where: {
                    appointmentId,
                    type: 'INITIAL',
                    status: 'PENDING',
                },
                data: {
                    status: 'FAILED',
                    gatewayPaymentId: mpPaymentIdStr,
                },
            })
        }
    } else if (mpStatus === 'refunded' || mpStatus === 'charged_back') {
        if (paymentType === 'EXTENSION') {
            await prisma.transaction.updateMany({
                where: { gatewayPaymentId: mpPaymentIdStr },
                data: { status: 'REFUNDED' },
            })
        } else {
            await prisma.$transaction([
                prisma.transaction.updateMany({
                    where: { appointmentId, type: 'INITIAL' },
                    data: {
                        status: 'REFUNDED',
                        gatewayPaymentId: mpPaymentIdStr,
                    },
                }),
                prisma.appointment.updateMany({
                    where: {
                        id: appointmentId,
                        status: { in: ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED'] },
                    },
                    data: {
                        status: 'CANCELLED',
                        endedAt: new Date(),
                    },
                }),
            ])
        }
    }

    return {
        ok: true,
        appointmentId,
        mpStatus,
        paymentType,
    }
}
