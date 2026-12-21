export function storageFor<T extends {storage: unknown}>(client:T,env?:NodeJS.ProcessEnv):T['storage'];
export function dockerSignedUploadUrl(data:{signedUrl:string},env?:NodeJS.ProcessEnv):string|undefined;
export function createDockerStorage(env?:NodeJS.ProcessEnv,fetcher?:typeof fetch):unknown;
export function dockerStorageReady(env?:NodeJS.ProcessEnv,fetcher?:typeof fetch):Promise<boolean>;
