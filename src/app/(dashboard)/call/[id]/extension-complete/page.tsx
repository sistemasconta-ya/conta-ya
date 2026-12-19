import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import ExtensionCompleteClient from './extension-complete-client'

export const dynamic = 'force-dynamic'

interface ExtensionCompletePageProps {
    params: Promise<{ id: string }>
    searchParams: Promise<{
        payment_id?: string | string[]
        collection_id?: string | string[]
        mp_status?: string | string[]
        status?: string | string[]
        collection_status?: string | string[]
    }>
}

export default async function ExtensionCompletePage({
    params,
    searchParams,
}: ExtensionCompletePageProps) {
    const { userId } = await auth()
    if (!userId) {
        redirect('/sign-in')
    }

    const { id } = await params
    const query = await searchParams
    const pick = (val: string | string[] | undefined) => (Array.isArray(val) ? val[0] : val)

    const paymentId = pick(query.payment_id) ?? pick(query.collection_id) ?? null
    const mpStatus =
        pick(query.mp_status) ??
        pick(query.status) ??
        pick(query.collection_status) ??
        null

    return (
        <ExtensionCompleteClient
            appointmentId={id}
            paymentId={paymentId}
            mpStatus={mpStatus}
        />
    )
}
