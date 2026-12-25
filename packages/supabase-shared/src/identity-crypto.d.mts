export function base32(bytes:Uint8Array):string;
export function newTotpSecret():string;
export function totp(secret:string,step:number):string;
export function matchingStep(secret:string,code:unknown,now?:number):number|null;
export function seal(value:string):string;
export function unseal(value:string):string;
export function hashPassword(password:string):Promise<string>;
export function verifyPassword(password:unknown,stored:unknown):Promise<boolean>;
