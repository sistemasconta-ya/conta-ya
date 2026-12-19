import 'server-only'
import { prisma } from '@/lib/prisma'
import {
    ensureValidProfessionalMpToken,
    extractMercadoPagoPaymentDetails,
    fetchMercadoPagoPayment,
    getMercadoPagoConfig,
} from '@/lib/mercadopago'

export interface AdminSettlementItem {
    id: string
    appointmentId: string
    type: 'INITIAL' | 'EXTENSION'
    mpPaymentId: string | null
    createdAt: string
    status: 'PENDING' | 'ESCROW' | 'RELEASED' | 'REFUNDED' | 'FAILED'
    provider: string
    amountTotal: number
    platformFee: number
    professionalPayout: number
    mpProcessingFee: number
    mpTaxWithholding: number
    moneyReleaseDate: string | null
    moneyReleaseStatus: 'pending' | 'released' | null
    mpSyncedAt: string | null
    professionalName: string
    professionalEmail: string
    professionalSpecialty: string
    patientName: string
    patientEmail: string
}

export interface AdminSettlementsSummary {
    totalGrossVolume: number
    totalPlatformFee: number
    pendingReleasePlatformFee: number
    releasedPlatformFee: number
    nextReleaseDate: string | null
    pendingCount: number
    releasedCount: number
    syncedCount: number
}

export interface AdminSettlementsResponse {
    settlements: AdminSettlementItem[]
    summary: AdminSettlementsSummary
}

const SYNC_TTL_MS = 5 * 60 * 1000 // 5 minutos de caché en BD para evitar saturar la API de MP

export async function getAdminSettlements(options?: {
    forceSync?: boolean
}): Promise<AdminSettlementsResponse> {
    const forceSync = Boolean(options?.forceSync)

    const transactions = await prisma.transaction.findMany({
        where: {
            status: { in: ['ESCROW', 'RELEASED', 'REFUNDED'] },
        },
        include: {
            appointment: {
                select: {
                    id: true,
                    patient: {
                        select: {
                            fullName: true,
                            email: true,
                        },
                    },
                    professional: {
                        select: {
                            fullName: true,
                            email: true,
                            professionalProfile: {
                                select: {
                                    id: true,
                                    specialty: true,
                                    mpAccessToken: true,
                                    mpRefreshToken: true,
                                    mpTokenExpiresAt: true,
                                },
                            },
                        },
                    },
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    })

    const { accessToken: platformToken } = getMercadoPagoConfig()
    let syncedCount = 0

    const settlements: AdminSettlementItem[] = []

    for (const tx of transactions) {
        const isNumericMpPayment = Boolean(
            tx.gatewayPaymentId && /^\d+$/.test(tx.gatewayPaymentId.trim())
        )

        let amountTotal = Number(tx.amountTotal)
        let platformFee = Number(tx.platformFee)
        let professionalPayout = Number(tx.professionalPayout)
        let status = tx.status
        let moneyReleaseDate = tx.moneyReleaseDate
        let moneyReleaseStatus = tx.moneyReleaseStatus
        let mpProcessingFee = tx.mpProcessingFee ? Number(tx.mpProcessingFee) : 0
        let mpTaxWithholding = tx.mpTaxWithholding ? Number(tx.mpTaxWithholding) : 0
        let mpSyncedAt = tx.mpSyncedAt

        const isReleaseDue =
            Boolean(moneyReleaseDate && Date.now() >= moneyReleaseDate.getTime()) &&
            moneyReleaseStatus !== 'released'

        const isCacheStale =
            !mpSyncedAt || Date.now() - mpSyncedAt.getTime() > SYNC_TTL_MS

        const needsMpSync =
            isNumericMpPayment &&
            (status === 'ESCROW' || status === 'RELEASED') &&
            (forceSync || (moneyReleaseStatus !== 'released' && (isCacheStale || isReleaseDue)))

        if (needsMpSync && tx.gatewayPaymentId) {
            const candidateTokens: string[] = []
            const proProfile = tx.appointment.professional?.professionalProfile

            if (proProfile?.mpAccessToken) {
                const validProToken = await ensureValidProfessionalMpToken(proProfile)
                if (validProToken) candidateTokens.push(validProToken)
            }
            if (platformToken && !candidateTokens.includes(platformToken)) {
                candidateTokens.push(platformToken)
            }

            let payment = null
            for (const token of candidateTokens) {
                payment = await fetchMercadoPagoPayment(tx.gatewayPaymentId.trim(), token)
                if (payment) break
            }

            if (payment) {
                syncedCount += 1
                const details = extractMercadoPagoPaymentDetails(payment)
                const now = new Date()

                if (typeof payment.transaction_amount === 'number' && payment.transaction_amount > 0) {
                    amountTotal = Math.round(payment.transaction_amount * 100) / 100
                }
                if (details.applicationFee !== null) {
                    platformFee = details.applicationFee
                }
                if (
                    typeof payment.transaction_details?.net_received_amount === 'number' &&
                    payment.transaction_details.net_received_amount > 0
                ) {
                    professionalPayout =
                        Math.round(payment.transaction_details.net_received_amount * 100) / 100
                }

                moneyReleaseDate = details.moneyReleaseDate
                moneyReleaseStatus = details.moneyReleaseStatus
                mpProcessingFee = details.mpProcessingFee
                mpTaxWithholding = details.mpTaxWithholding
                mpSyncedAt = now

                if (payment.status === 'refunded' || payment.status === 'charged_back') {
                    status = 'REFUNDED'
                } else if (moneyReleaseStatus === 'released') {
                    status = 'RELEASED'
                } else if (payment.status === 'approved') {
                    status = 'ESCROW'
                }

                await prisma.transaction.update({
                    where: { id: tx.id },
                    data: {
                        amountTotal,
                        platformFee,
                        professionalPayout,
                        status,
                        moneyReleaseDate,
                        moneyReleaseStatus,
                        mpProcessingFee,
                        mpTaxWithholding,
                        mpSyncedAt,
                    },
                })
            }
        }

        const normalizedReleaseStatus: 'pending' | 'released' | null =
            moneyReleaseStatus === 'released' || status === 'RELEASED'
                ? 'released'
                : status === 'ESCROW'
                ? 'pending'
                : null

        settlements.push({
            id: tx.id,
            appointmentId: tx.appointmentId,
            type: tx.type,
            mpPaymentId: isNumericMpPayment ? tx.gatewayPaymentId : null,
            createdAt: tx.createdAt.toISOString(),
            status,
            provider: tx.provider,
            amountTotal,
            platformFee,
            professionalPayout,
            mpProcessingFee,
            mpTaxWithholding,
            moneyReleaseDate: moneyReleaseDate ? moneyReleaseDate.toISOString() : null,
            moneyReleaseStatus: normalizedReleaseStatus,
            mpSyncedAt: mpSyncedAt ? mpSyncedAt.toISOString() : null,
            professionalName: tx.appointment.professional?.fullName || 'Sin asignar',
            professionalEmail: tx.appointment.professional?.email || '',
            professionalSpecialty:
                tx.appointment.professional?.professionalProfile?.specialty || 'Consulta',
            patientName: tx.appointment.patient.fullName || 'Paciente',
            patientEmail: tx.appointment.patient.email,
        })
    }

    let totalGrossVolume = 0
    let totalPlatformFee = 0
    let pendingReleasePlatformFee = 0
    let releasedPlatformFee = 0
    let pendingCount = 0
    let releasedCount = 0
    let nextReleaseTimestamp: number | null = null

    for (const item of settlements) {
        if (item.status === 'REFUNDED' || item.status === 'FAILED') continue

        totalGrossVolume += item.amountTotal
        totalPlatformFee += item.platformFee

        if (item.moneyReleaseStatus === 'released') {
            releasedPlatformFee += item.platformFee
            releasedCount += 1
        } else {
            pendingReleasePlatformFee += item.platformFee
            pendingCount += 1
            if (item.moneyReleaseDate) {
                const ts = new Date(item.moneyReleaseDate).getTime()
                if (Number.isFinite(ts) && (nextReleaseTimestamp === null || ts < nextReleaseTimestamp)) {
                    nextReleaseTimestamp = ts
                }
            }
        }
    }

    const round2 = (n: number) => Math.round(n * 100) / 100

    return {
        settlements,
        summary: {
            totalGrossVolume: round2(totalGrossVolume),
            totalPlatformFee: round2(totalPlatformFee),
            pendingReleasePlatformFee: round2(pendingReleasePlatformFee),
            releasedPlatformFee: round2(releasedPlatformFee),
            nextReleaseDate: nextReleaseTimestamp ? new Date(nextReleaseTimestamp).toISOString() : null,
            pendingCount,
            releasedCount,
            syncedCount,
        },
    }
}
