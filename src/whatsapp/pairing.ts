export interface PairingCredentials { registered?:boolean; me?:unknown; pairingCode?:unknown; }
// A failed, unregistered pairing attempt may leave transient markers in creds.
// Clear only those markers; never touch registered sessions or encryption keys.
export function clearIncompletePairingMarkers<T extends PairingCredentials>(creds:T){
 if(creds.registered)return false;
 const changed=Object.prototype.hasOwnProperty.call(creds,'me')||Object.prototype.hasOwnProperty.call(creds,'pairingCode');
 delete creds.me;delete creds.pairingCode;
 return changed;
}

export interface PairingSocket {
 waitForConnectionUpdate(check:(update:{qr?:string})=>Promise<boolean|undefined>,timeoutMs:number):Promise<void>;
 requestPairingCode(phone:string):Promise<string>;
}
export async function requestReadyPairing(socket:PairingSocket,phone:string,ready:boolean,isCurrent:()=>boolean){
 if(!ready)await socket.waitForConnectionUpdate(async update=>Boolean(update.qr),25000);
 if(!isCurrent())throw new Error('PAIRING_CONNECTION_CHANGED');
 return socket.requestPairingCode(phone);
}

// Reset only credentials explicitly revoked by WhatsApp, never a healthy session.
// Community settings and durable delivery queues remain in the existing vault.
export function recoverRevokedSession<T>(data:{creds:T;keys:Record<string,Record<string,unknown>>;sessionRevoked?:boolean},state:{creds:T},create:()=>T){
 if(!data.sessionRevoked)return false;
 const creds=create();data.creds=creds;state.creds=creds;data.keys={};data.sessionRevoked=false;return true;
}

// Apply the retry window only after WhatsApp actually returns a pairing code.
export function createPairingCooldown(intervalMs=60000){
 let lastSuccessAt=0;
 return {
  remainingMs(now=Date.now()){return lastSuccessAt===0?0:Math.max(0,intervalMs-(now-lastSuccessAt));},
  markSuccess(now=Date.now()){lastSuccessAt=now;}
 };
}
