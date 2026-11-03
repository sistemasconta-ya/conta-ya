import 'server-only'
import { RoomServiceClient } from 'livekit-server-sdk'

export function getLiveKitRoomName(appointmentId: string) {
    return `appointment-${appointmentId}`
}

export function createLiveKitRoomServiceClient() {
    const serverUrl = process.env.LIVEKIT_URL
    const apiKey = process.env.LIVEKIT_API_KEY
    const apiSecret = process.env.LIVEKIT_API_SECRET

    if (!serverUrl || !apiKey || !apiSecret) {
        return null
    }

    const apiHost = serverUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')
    return new RoomServiceClient(apiHost, apiKey, apiSecret)
}
