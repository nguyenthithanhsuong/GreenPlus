export type DiagnosticResult={id:string;label:string;status:"pass"|"fail"|"configured"|"unconfigured";detail:string;checkedAt:string;latencyMs:number|null};
export function platformDiagnostics(env?:NodeJS.ProcessEnv,fetcher?:typeof fetch,extra?:Record<string,{label:string;run:()=>Promise<unknown>}>):Promise<DiagnosticResult[]>;
export function testBetterStack(env?:NodeJS.ProcessEnv,fetcher?:typeof fetch):Promise<{id:string;status:string;checkedAt:string}>;
