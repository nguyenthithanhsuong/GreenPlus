import { AsyncLocalStorage } from "node:async_hooks";

export type TenantScope = {
  userId: string;
  role: "manager" | "employee";
  storeIds: string[];
};

export type PortalRequestContext = {
  sessionToken: string;
  storeId: string | null;
  isPlatformAdmin: boolean;
};

type StoreState = {
  scope: TenantScope | null;
  portal: PortalRequestContext | null;
};

const context = new AsyncLocalStorage<StoreState>();

export const activeTenantScope = () => context.getStore()?.scope ?? null;
export const activePortalContext = () => context.getStore()?.portal ?? null;

export const ensurePortalState = (): StoreState => {
  let state = context.getStore();
  if (!state) {
    state = { scope: null, portal: null };
    context.enterWith(state);
  }
  return state;
};

export const enterPortalContext = (portal: PortalRequestContext) => {
  const current = context.getStore();
  context.enterWith({ scope: current?.scope ?? null, portal });
};

export const runTenantScope = <T>(
  scope: TenantScope | null,
  fn: () => Promise<T>,
  portal?: PortalRequestContext,
) => context.run({ scope, portal: portal ?? null }, fn);

export const runPortalStore = <T>(
  storeId: string,
  fn: () => Promise<T>,
) => {
  const current = context.getStore();
  const basePortal = current?.portal;
  if (!basePortal?.sessionToken) {
    throw new Error("Missing portal session context");
  }
  return context.run(
    {
      scope: current?.scope ?? null,
      portal: { ...basePortal, storeId },
    },
    fn,
  );
};
