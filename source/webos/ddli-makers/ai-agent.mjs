import {createAiGateway} from '../ddli-lite/src/ai-gateway.mjs'

// Status is authenticated by the application service; chat is disabled.
const gateway=createAiGateway()
export const onRequest=context=>gateway(context)
