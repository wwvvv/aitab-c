import { createMakersHandler } from '../../src/runtime.mjs'

// Root assembler must supply reviewed original native defaults. This source
// entry intentionally fails closed until that artifact exists; never silently
// seed empty fixture defaults into real user accounts.
const key = Symbol.for('ddli.lite.makers.runtime.v1')
const handler = globalThis[key] ??= createMakersHandler()
export const onRequest = context => handler(context)
