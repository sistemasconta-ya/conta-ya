import { NextResponse } from 'next/server'
import { getCurrentUserAdminStatus } from '@/lib/admin'
import { getAdminSettlements } from '@/lib/settlements'

export const dynamic = 'force-dynamic'

export async function GET() {
    const { userId, isSuperAdmin } = await getCurrentUserAdminStatus()

    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    if (!isSuperAdmin) {
        return NextResponse.json({ error: 'Acceso denegado: requiere rol ADMIN' }, { status: 403 })
    }

    try {
        const data = await getAdminSettlements({ forceSync: false })
        return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
        console.error('Error cargando liquidaciones en /api/admin/settlements:', error)
        return NextResponse.json(
            { error: 'No se pudieron consultar las liquidaciones de Mercado Pago' },
            { status: 500 }
        )
    }
}

export async function POST() {
    const { userId, isSuperAdmin } = await getCurrentUserAdminStatus()

    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    if (!isSuperAdmin) {
        return NextResponse.json({ error: 'Acceso denegado: requiere rol ADMIN' }, { status: 403 })
    }

    try {
        const data = await getAdminSettlements({ forceSync: true })
        return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
        console.error('Error sincronizando liquidaciones con Mercado Pago:', error)
        return NextResponse.json(
            { error: 'No se pudo sincronizar el estado de liberación con Mercado Pago' },
            { status: 500 }
        )
    }
}
