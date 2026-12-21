export function controlConfig(env?: NodeJS.ProcessEnv): {base:string;key:string};
export function controlRpc(name:string,body?:Record<string,unknown>,env?:NodeJS.ProcessEnv,fetcher?:typeof fetch):Promise<any>;
export function withProviderRoute<T extends (...args: any[]) => any>(handler:T):T;
export function previewBlockedPath(path:string):boolean;
export function previewMutationAllowed(path:string,method:string):boolean;
export function withProviderRead<T>(action:()=>Promise<T>|T,env?:NodeJS.ProcessEnv):Promise<T>;
