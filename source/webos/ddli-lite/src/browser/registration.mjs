import {createIdentityApi} from './identity-api.mjs';

// The registration switch is authoritative on the server; an outage answers 503
// and must read as closed, never as open.
export async function registrationStatus(fetchImpl=globalThis.fetch){
 try{return await createIdentityApi({fetchImpl}).registrationOpen();}catch{return false;}
}
